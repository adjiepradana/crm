import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createTicketService,
  DEFAULT_SLA_HOURS,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_TRANSITIONS,
} from "../src/modules/tickets/ticket.service.js";
import { can, Permissions as P, Roles } from "../src/security/rbac.js";

function createMockUow(initialTickets = [], customers = []) {
  const ticketStore = new Map(initialTickets.map((t) => [t.id, { ...t }]));
  const messageStore = new Map();
  const customerStore = new Map(customers.map((c) => [c.id, { ...c }]));
  const auditLogs = [];

  const repo = {
    async findById(id) {
      return ticketStore.get(id) ?? null;
    },
    async list({ branchId, customerId, status, priority, category }) {
      return Array.from(ticketStore.values()).filter((t) => {
        if (branchId && t.branchId !== branchId) return false;
        if (customerId && t.customerId !== customerId) return false;
        if (status && t.status !== status) return false;
        if (priority && t.priority !== priority) return false;
        if (category && t.category !== category) return false;
        return true;
      });
    },
    async insert(t) {
      const id = t.id || `ticket-${Date.now()}-${Math.random()}`;
      const ticketNo =
        t.ticketNo || `TIK-202611-${Math.floor(1000 + Math.random() * 9000)}`;
      const newTicket = { ...t, id, ticketNo, createdAt: new Date() };
      ticketStore.set(id, newTicket);
      return newTicket;
    },
    async updateStatus(id, { status, resolvedAt }) {
      const current = ticketStore.get(id);
      if (!current) return null;
      const updated = { ...current, status, resolvedAt, updatedAt: new Date() };
      ticketStore.set(id, updated);
      return updated;
    },
    async addMessage({ ticketId, senderId, senderType, message, isInternal }) {
      const id = `msg-${Date.now()}-${Math.random()}`;
      const msg = {
        id,
        ticketId,
        senderId,
        senderType,
        message,
        isInternal,
        createdAt: new Date(),
      };
      const list = messageStore.get(ticketId) ?? [];
      list.push(msg);
      messageStore.set(ticketId, list);
      return msg;
    },
    async listMessages(ticketId) {
      return messageStore.get(ticketId) ?? [];
    },
    async findBreachedTickets() {
      const now = new Date();
      return Array.from(ticketStore.values()).filter(
        (t) =>
          ["OPEN", "IN_PROGRESS"].includes(t.status) &&
          new Date(t.slaDueAt) < now,
      );
    },
  };

  const customerRepo = {
    async findById(id) {
      return customerStore.get(id) ?? null;
    },
  };

  const auditRepo = {
    async append(entry) {
      auditLogs.push(entry);
    },
  };

  return {
    repos: {
      tickets: repo,
      customers: customerRepo,
      audit: auditRepo,
    },
    auditLogs,
    messageStore,
    async run(fn) {
      return fn({
        tickets: repo,
        customers: customerRepo,
        audit: auditRepo,
      });
    },
  };
}

describe("Ticketing Domain & SLA Rules", () => {
  it("defines correct SLA hours by priority", () => {
    assert.equal(DEFAULT_SLA_HOURS.URGENT, 4);
    assert.equal(DEFAULT_SLA_HOURS.HIGH, 12);
    assert.equal(DEFAULT_SLA_HOURS.MEDIUM, 24);
    assert.equal(DEFAULT_SLA_HOURS.LOW, 48);
  });

  it("validates ticket categories and statuses sets", () => {
    assert.deepEqual(TICKET_CATEGORIES, [
      "TRANSACTION",
      "APPRAISAL",
      "SERVICE",
      "GENERAL",
    ]);
    assert.deepEqual(TICKET_PRIORITIES, ["LOW", "MEDIUM", "HIGH", "URGENT"]);
    assert.deepEqual(TICKET_STATUSES, [
      "OPEN",
      "IN_PROGRESS",
      "ESCALATED",
      "RESOLVED",
      "CLOSED",
    ]);
  });

  it("restricts invalid ticket transitions", () => {
    assert.deepEqual(TICKET_TRANSITIONS.CLOSED, []);
    assert.ok(TICKET_TRANSITIONS.OPEN.includes("IN_PROGRESS"));
    assert.ok(TICKET_TRANSITIONS.OPEN.includes("ESCALATED"));
    assert.ok(TICKET_TRANSITIONS.OPEN.includes("RESOLVED"));
    assert.ok(TICKET_TRANSITIONS.RESOLVED.includes("IN_PROGRESS")); // Reopen
    assert.ok(!TICKET_TRANSITIONS.RESOLVED.includes("ESCALATED"));
  });
});

describe("Ticket Service - Lifecycle & Operations", () => {
  const actorHq = { id: "u-hq-1", role: Roles.HQ_STAFF, branchId: null };
  const actorBranch = {
    id: "u-br-1",
    role: Roles.BRANCH_HEAD,
    branchId: "br-jkt",
  };
  const customer = { id: "cust-1", fullName: "Budi Santoso" };

  it("creates ticket with default SLA and audits the event", async () => {
    const published = [];
    const bus = {
      publish: (event, payload) => published.push({ event, payload }),
    };
    const uow = createMockUow([], [customer]);
    const service = createTicketService({ uow, bus });

    const ticket = await service.create(actorHq, {
      customerId: customer.id,
      category: "APPRAISAL",
      priority: "URGENT",
      subject: "Inquiry on gold valuation",
      description: "Customer requests clarification on buyback discount rate.",
    });

    assert.ok(ticket.id);
    assert.match(ticket.ticketNo, /^TIK-/);
    assert.equal(ticket.priority, "URGENT");
    assert.equal(ticket.slaHours, 4);
    assert.ok(ticket.slaDueAt instanceof Date);

    // Initial message was created from description
    const messages = await uow.repos.tickets.listMessages(ticket.id);
    assert.equal(messages.length, 1);
    assert.equal(
      messages[0].message,
      "Customer requests clarification on buyback discount rate.",
    );

    // Audit log was recorded
    assert.equal(uow.auditLogs.length, 1);
    assert.equal(uow.auditLogs[0].action, "TICKET_CREATED");

    // Event bus published
    assert.equal(published.length, 1);
    assert.equal(published[0].event, "ticket.created");
  });

  it("enforces branch scoping for branch staff", async () => {
    const uow = createMockUow([], [customer]);
    const service = createTicketService({ uow });

    // Branch staff cannot create a ticket for another branch
    await assert.rejects(
      () =>
        service.create(actorBranch, {
          customerId: customer.id,
          branchId: "br-bdg", // Mismatch!
          category: "GENERAL",
          subject: "Test",
        }),
      /outside your branch scope/,
    );

    // Branch staff automatically defaults to their branch
    const ticket = await service.create(actorBranch, {
      customerId: customer.id,
      category: "GENERAL",
      subject: "Branch local inquiry",
    });
    assert.equal(ticket.branchId, "br-jkt");
  });

  it("handles status transitions and sets resolved timestamp", async () => {
    const published = [];
    const bus = {
      publish: (event, payload) => published.push({ event, payload }),
    };
    const existingTicket = {
      id: "tick-101",
      ticketNo: "TIK-202611-1001",
      customerId: customer.id,
      branchId: null,
      category: "SERVICE",
      priority: "MEDIUM",
      status: "OPEN",
      subject: "Complaint about wait time",
      slaHours: 24,
      slaDueAt: new Date(Date.now() + 86400000),
      resolvedAt: null,
    };
    const uow = createMockUow([existingTicket], [customer]);
    const service = createTicketService({ uow, bus });

    // Transition: OPEN -> IN_PROGRESS
    const inProgress = await service.updateStatus(actorHq, existingTicket.id, {
      status: "IN_PROGRESS",
      note: "Investigating with branch manager",
    });
    assert.equal(inProgress.status, "IN_PROGRESS");

    // Transition: IN_PROGRESS -> RESOLVED
    const resolved = await service.updateStatus(actorHq, existingTicket.id, {
      status: "RESOLVED",
      note: "Issue resolved with customer compensation",
    });
    assert.equal(resolved.status, "RESOLVED");
    assert.ok(resolved.resolvedAt instanceof Date);

    // Reopen: RESOLVED -> IN_PROGRESS clears resolvedAt
    const reopened = await service.updateStatus(actorHq, existingTicket.id, {
      status: "IN_PROGRESS",
      note: "Customer reopened inquiry",
    });
    assert.equal(reopened.status, "IN_PROGRESS");
    assert.equal(reopened.resolvedAt, null);

    // Invalid transition: IN_PROGRESS -> INVALID should fail
    await assert.rejects(
      () =>
        service.updateStatus(actorHq, existingTicket.id, { status: "OPEN" }),
      /Cannot transition ticket/,
    );
  });

  it("adds internal notes and customer replies to ticket thread", async () => {
    const published = [];
    const bus = {
      publish: (event, payload) => published.push({ event, payload }),
    };
    const existingTicket = {
      id: "tick-201",
      ticketNo: "TIK-202611-2001",
      customerId: customer.id,
      branchId: null,
      status: "IN_PROGRESS",
    };
    const uow = createMockUow([existingTicket], [customer]);
    const service = createTicketService({ uow, bus });

    const msg = await service.addMessage(actorHq, existingTicket.id, {
      message: "Internal check with security camera footage completed.",
      isInternal: true,
    });

    assert.equal(msg.isInternal, true);
    assert.equal(msg.ticketId, existingTicket.id);

    const detail = await service.findById(actorHq, existingTicket.id);
    assert.equal(detail.messages.length, 1);
    assert.equal(detail.messages[0].isInternal, true);

    assert.ok(published.some((p) => p.event === "ticket.message_added"));
  });

  it("automatically detects and escalates breached tickets", async () => {
    const published = [];
    const bus = {
      publish: (event, payload) => published.push({ event, payload }),
    };
    const overdueTicket = {
      id: "tick-overdue-1",
      ticketNo: "TIK-202611-9999",
      customerId: customer.id,
      branchId: null,
      category: "TRANSACTION",
      priority: "HIGH",
      status: "IN_PROGRESS",
      subject: "Urgent transfer failure",
      slaHours: 12,
      slaDueAt: new Date(Date.now() - 3600000), // Overdue by 1 hour
    };
    const regularTicket = {
      id: "tick-regular-1",
      ticketNo: "TIK-202611-8888",
      customerId: customer.id,
      branchId: null,
      category: "GENERAL",
      priority: "LOW",
      status: "OPEN",
      subject: "Normal inquiry",
      slaHours: 48,
      slaDueAt: new Date(Date.now() + 86400000), // Still valid
    };

    const uow = createMockUow([overdueTicket, regularTicket], [customer]);
    const service = createTicketService({ uow, bus });

    const result = await service.checkSlaBreaches();

    assert.equal(result.escalatedCount, 1);
    assert.equal(result.tickets[0].id, overdueTicket.id);
    assert.equal(result.tickets[0].status, "ESCALATED");

    // System note added to thread
    const msgs = await uow.repos.tickets.listMessages(overdueTicket.id);
    assert.ok(
      msgs.some(
        (m) => m.senderType === "SYSTEM" && m.message.includes("SLA Breached"),
      ),
    );

    // Event bus published escalation
    assert.ok(
      published.some(
        (p) =>
          p.event === "ticket.escalated" &&
          p.payload.ticketId === overdueTicket.id &&
          p.payload.reason === "SLA_BREACH",
      ),
    );

    // Audit log was recorded
    assert.ok(
      uow.auditLogs.some(
        (l) =>
          l.action === "TICKET_SLA_BREACHED" && l.entityId === overdueTicket.id,
      ),
    );
  });
});

describe("Ticketing RBAC Matrix", () => {
  it("verifies ticket permissions per role", () => {
    // HQ_STAFF has full access
    assert.ok(can(Roles.HQ_STAFF, P.TICKET_READ));
    assert.ok(can(Roles.HQ_STAFF, P.TICKET_WRITE));
    assert.ok(can(Roles.HQ_STAFF, P.TICKET_RESOLVE));

    // CUSTOMER_SERVICE has full ticket management
    assert.ok(can(Roles.CUSTOMER_SERVICE, P.TICKET_READ));
    assert.ok(can(Roles.CUSTOMER_SERVICE, P.TICKET_WRITE));
    assert.ok(can(Roles.CUSTOMER_SERVICE, P.TICKET_RESOLVE));

    // BRANCH_HEAD has ticket read, write, resolve
    assert.ok(can(Roles.BRANCH_HEAD, P.TICKET_READ));
    assert.ok(can(Roles.BRANCH_HEAD, P.TICKET_WRITE));
    assert.ok(can(Roles.BRANCH_HEAD, P.TICKET_RESOLVE));

    // APPRAISER only has read access for context
    assert.ok(can(Roles.APPRAISER, P.TICKET_READ));
    assert.ok(!can(Roles.APPRAISER, P.TICKET_WRITE));
    assert.ok(!can(Roles.APPRAISER, P.TICKET_RESOLVE));
  });
});
