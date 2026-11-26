import { actorOf, queryOf } from "../../core/http/context.js";
import { created, ok, pageMeta } from "../../core/http/response.js";
import { v, validate } from "../../core/validation.js";
import { Permissions as P } from "../../security/rbac.js";

const calculateSchema = v.object({
  weightGram: v.number({ required: true, min: 0.001, max: 100_000 }),
  purityKarat: v.number({ required: true, min: 0.1, max: 24 }),
  marginPct: v.number({ min: 0, max: 100 }),
  source: v.string({ max: 32 }),
});

const updatePriceSchema = v.object({
  source: v.string({ max: 32 }),
  buyPrice: v.number({ required: true, min: 1000 }),
  buybackPrice: v.number({ required: true, min: 1000 }),
  notes: v.string({ max: 200 }),
  effectiveAt: v.datetime(),
});

export function registerGoldPriceRoutes(router, { pricing, guard }) {
  const { authenticate, authorize } = guard;

  router.get(
    "/api/v1/pricing/latest",
    authenticate,
    authorize(P.DASHBOARD_READ),
    async (ctx) => {
      const query = queryOf(ctx);
      const source = typeof query.source === "string" ? query.source : "ANTAM";
      const price = await pricing.getLatestPrice(source);
      ok(ctx, price);
    },
  );

  router.post(
    "/api/v1/pricing/calculate",
    authenticate,
    authorize(P.APPRAISAL_READ),
    async (ctx) => {
      const input = validate(calculateSchema, ctx.body);
      const calculated = await pricing.calculateAppraisalOffer(input);
      ok(ctx, calculated);
    },
  );

  router.post(
    "/api/v1/pricing",
    authenticate,
    authorize(P.INTEGRATION_MANAGE), // Khusus staf pusat
    async (ctx) => {
      const input = validate(updatePriceSchema, ctx.body);
      const updated = await pricing.setPrice(actorOf(ctx), input);
      created(ctx, updated);
    },
  );

  router.get(
    "/api/v1/pricing/history",
    authenticate,
    authorize(P.DASHBOARD_READ),
    async (ctx) => {
      const query = queryOf(ctx);
      const source = typeof query.source === "string" ? query.source : "ANTAM";
      const page = Number(query.page) || 1;
      const pageSize = Number(query.pageSize) || 20;

      const { items, total } = await pricing.listHistory({
        source,
        page,
        pageSize,
      });
      ok(ctx, items, { meta: pageMeta(page, pageSize, total) });
    },
  );
}
