import { Errors } from "../../core/errors.js";
import { assertBranchAccess, branchScopeOf } from "../../shared/scope.js";

export const DEFAULT_SLA_HOURS = Object.freeze({
  URGENT: 4,
  HIGH: 12,
  MEDIUM: 24,
  LOW: 48,
});

export const TICKET_TRANSITIONS = Object.freeze({
  OPEN: ["IN_PROGRESS", "ESCALATED", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["ESCALATED", "RESOLVED", "CLOSED"],
  ESCALATED: ["IN_PROGRESS", "RESOLVED", "CLOSED"],
  RESOLVED: ["IN_PROGRESS", "CLOSED"],
  CLOSED: [],
});

export const TICKET_CATEGORIES = Object.freeze([
  "TRANSACTION",
  "APPRAISAL",
  "SERVICE",
  "GENERAL",
]);

export const TICKET_PRIORITIES = Object.freeze([
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
]);

export const TICKET_STATUSES = Object.freeze([
  "OPEN",
  "IN_PROGRESS",
  "ESCALATED",
  "RESOLVED",
  "CLOSED",
]);

export function createTicketService({ uow, bus, logger }) {
  function resolveTicketBranch(actor, requestedBranchId) {
    if (actor.branchId) {
      if (requestedBranchId && requestedBranchId !== actor.branchId) {
        throw Errors.forbidden("This record is outside your branch scope");
      }
      return actor.branchId;
    }
    return requestedBranchId ?? null;
  }

  return Object.freeze({
    async list(
      actor,
      {
        branchId,
        customerId,
        status,
        priority,
        category,
        assignedTo,
        page = 1,
        pageSize = 20,
      } = {},
    ) {
      const scopeBranch = branchScopeOf(actor);
      return uow.repos.tickets.list({
        branchId: scopeBranch ?? branchId ?? null,
        customerId: customerId ?? null,
        status: status ?? null,
        priority: priority ?? null,
        category: category ?? null,
        assignedTo: assignedTo ?? null,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
    },

    async findById(actor, id) {
      const ticket = await uow.repos.tickets.findById(id);
      if (!ticket) throw Errors.notFound("Ticket");
      assertBranchAccess(actor, ticket.branchId);

      const messages = await uow.repos.tickets.listMessages(id);
      return { ...ticket, messages };
    },

    async create(actor, input) {
      const branchId = resolveTicketBranch(actor, input.branchId);
      const priority = input.priority ?? "MEDIUM";
      const slaHours = input.slaHours ?? DEFAULT_SLA_HOURS[priority] ?? 24;
      const slaDueAt = new Date(Date.now() + slaHours * 3600 * 1000);

      const result = await uow.run(async ({ tickets, customers, audit }) => {
        const customer = await customers.findById(input.customerId);
        if (!customer) throw Errors.notFound("Customer");

        const ticket = await tickets.insert({
          ...input,
          branchId,
          priority,
          slaHours,
          slaDueAt,
          createdBy: actor.id,
        });

        if (input.description) {
          await tickets.addMessage({
            ticketId: ticket.id,
            senderId: actor.id,
            senderType: "STAFF",
            message: input.description,
            isInternal: false,
          });
        }

        await audit.append({
          actor,
          action: "TICKET_CREATED",
          entityType: "ticket",
          entityId: ticket.id,
          diff: { after: ticket },
        });

        return ticket;
      });

      bus?.publish?.("ticket.created", { ticket: result, actor });
      return result;
    },

    async updateStatus(actor, id, { status, note }) {
      const result = await uow.run(async ({ tickets, audit }) => {
        const current = await tickets.findById(id, { forUpdate: true });
        if (!current) throw Errors.notFound("Ticket");
        assertBranchAccess(actor, current.branchId);

        const allowed = TICKET_TRANSITIONS[current.status] ?? [];
        if (!allowed.includes(status)) {
          throw Errors.conflict(
            `Cannot transition ticket from ${current.status} to ${status}`,
          );
        }

        let resolvedAt = current.resolvedAt;
        if (status === "RESOLVED") {
          resolvedAt = new Date();
        } else if (current.status === "RESOLVED" && status === "IN_PROGRESS") {
          resolvedAt = null;
        }

        const updated = await tickets.updateStatus(id, { status, resolvedAt });

        if (note) {
          await tickets.addMessage({
            ticketId: id,
            senderId: actor.id,
            senderType: "STAFF",
            message: note,
            isInternal: true,
          });
        }

        await audit.append({
          actor,
          action: "TICKET_STATUS_CHANGED",
          entityType: "ticket",
          entityId: id,
          diff: { before: { status: current.status }, after: { status } },
        });

        return { previousStatus: current.status, updated };
      });

      bus?.publish?.("ticket.status_changed", {
        ticketId: id,
        from: result.previousStatus,
        to: status,
        actor,
      });

      if (status === "ESCALATED") {
        bus?.publish?.("ticket.escalated", { ticketId: id, actor });
      }

      return result.updated;
    },

    async addMessage(actor, id, { message, isInternal = false }) {
      const result = await uow.run(async ({ tickets, audit }) => {
        const ticket = await tickets.findById(id);
        if (!ticket) throw Errors.notFound("Ticket");
        assertBranchAccess(actor, ticket.branchId);

        const msg = await tickets.addMessage({
          ticketId: id,
          senderId: actor.id,
          senderType: "STAFF",
          message,
          isInternal,
        });

        await audit.append({
          actor,
          action: "TICKET_MESSAGE_ADDED",
          entityType: "ticket",
          entityId: id,
          diff: { messageId: msg.id, isInternal },
        });

        return msg;
      });

      bus?.publish?.("ticket.message_added", {
        ticketId: id,
        messageId: result.id,
        actor,
        isInternal,
      });

      return result;
    },

    async checkSlaBreaches() {
      const breached = await uow.repos.tickets.findBreachedTickets();
      const escalated = [];

      for (const ticket of breached) {
        try {
          const updated = await uow.run(async ({ tickets, audit }) => {
            const t = await tickets.findById(ticket.id, { forUpdate: true });
            if (!t || !["OPEN", "IN_PROGRESS"].includes(t.status)) return null;

            const res = await tickets.updateStatus(ticket.id, {
              status: "ESCALATED",
            });
            await tickets.addMessage({
              ticketId: ticket.id,
              senderId: null,
              senderType: "SYSTEM",
              message:
                "SLA Breached: Automatic escalation triggered by SLA monitoring engine.",
              isInternal: true,
            });

            await audit.append({
              actor: { id: null, role: "SYSTEM" },
              action: "TICKET_SLA_BREACHED",
              entityType: "ticket",
              entityId: ticket.id,
              diff: {
                before: { status: t.status },
                after: { status: "ESCALATED" },
                slaDueAt: t.slaDueAt,
              },
            });

            return res;
          });

          if (updated) {
            escalated.push(updated);
            bus?.publish?.("ticket.escalated", {
              ticketId: ticket.id,
              reason: "SLA_BREACH",
            });
          }
        } catch (err) {
          logger?.error?.("ticket.sla_breach_failed", {
            ticketId: ticket.id,
            error: err.message,
          });
        }
      }

      return { escalatedCount: escalated.length, tickets: escalated };
    },
  });
}
