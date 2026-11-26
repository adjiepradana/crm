import { actorOf, queryOf } from "../../core/http/context.js";
import { created, ok } from "../../core/http/response.js";
import { v, validate } from "../../core/validation.js";
import { Permissions as P } from "../../security/rbac.js";
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "./ticket.service.js";

const idParams = v.object({ id: v.uuid({ required: true }) });

const listSchema = v.object({
  branchId: v.uuid(),
  customerId: v.uuid(),
  status: v.oneOf(TICKET_STATUSES),
  priority: v.oneOf(TICKET_PRIORITIES),
  category: v.oneOf(TICKET_CATEGORIES),
  assignedTo: v.uuid(),
  page: v.integer({ min: 1, default: 1 }),
  pageSize: v.integer({ min: 1, max: 100, default: 20 }),
});

const createSchema = v.object({
  customerId: v.uuid({ required: true }),
  branchId: v.uuid(),
  category: v.oneOf(TICKET_CATEGORIES, { required: true }),
  priority: v.oneOf(TICKET_PRIORITIES),
  subject: v.string({ required: true, min: 3, max: 200 }),
  description: v.string({ max: 5000 }),
  assignedTo: v.uuid(),
  slaHours: v.integer({ min: 1, max: 720 }),
});

const statusSchema = v.object({
  status: v.oneOf(TICKET_STATUSES, { required: true }),
  note: v.string({ max: 1000 }),
});

const messageSchema = v.object({
  message: v.string({ required: true, min: 1, max: 5000 }),
  isInternal: v.boolean(),
});

export function registerTicketRoutes(router, { tickets, guard }) {
  const { authenticate, authorize, idempotency } = guard;

  router.get(
    "/api/v1/tickets",
    authenticate,
    authorize(P.TICKET_READ),
    async (ctx) => {
      const query = validate(listSchema, queryOf(ctx));
      ok(ctx, await tickets.list(actorOf(ctx), query));
    },
  );

  router.post(
    "/api/v1/tickets",
    authenticate,
    authorize(P.TICKET_WRITE),
    idempotency,
    async (ctx) => {
      const input = validate(createSchema, ctx.body);
      created(ctx, await tickets.create(actorOf(ctx), input));
    },
  );

  router.post(
    "/api/v1/tickets/sla-check",
    authenticate,
    authorize(P.TICKET_WRITE),
    async (ctx) => {
      ok(ctx, await tickets.checkSlaBreaches());
    },
  );

  router.get(
    "/api/v1/tickets/:id",
    authenticate,
    authorize(P.TICKET_READ),
    async (ctx) => {
      const { id } = validate(idParams, ctx.params);
      ok(ctx, await tickets.findById(actorOf(ctx), id));
    },
  );

  router.patch(
    "/api/v1/tickets/:id/status",
    authenticate,
    authorize(P.TICKET_WRITE),
    idempotency,
    async (ctx) => {
      const { id } = validate(idParams, ctx.params);
      const input = validate(statusSchema, ctx.body);
      ok(ctx, await tickets.updateStatus(actorOf(ctx), id, input));
    },
  );

  router.post(
    "/api/v1/tickets/:id/messages",
    authenticate,
    authorize(P.TICKET_WRITE),
    async (ctx) => {
      const { id } = validate(idParams, ctx.params);
      const input = validate(messageSchema, ctx.body);
      created(ctx, await tickets.addMessage(actorOf(ctx), id, input));
    },
  );

  router.get(
    "/api/v1/customers/:id/tickets",
    authenticate,
    authorize(P.TICKET_READ),
    async (ctx) => {
      const { id } = validate(idParams, ctx.params);
      const query = validate(listSchema, queryOf(ctx));
      ok(ctx, await tickets.list(actorOf(ctx), { ...query, customerId: id }));
    },
  );
}
