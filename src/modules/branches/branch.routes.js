import { queryOf } from "../../core/http/context.js";
import { ok } from "../../core/http/response.js";
import { v, validate } from "../../core/validation.js";
import { Permissions as P } from "../../security/rbac.js";
import { syncBranches } from "./branch.sync.js";

const querySchema = v.object({
  province: v.string({ max: 100 }),
  city: v.string({ max: 100 }),
  q: v.string({ max: 100 }),
});

export function registerBranchRoutes(router, { uow, db, guard, logger }) {
  const { authenticate, authorize } = guard;

  // Daftar seluruh gerai cabang aktif
  router.get("/api/v1/branches", authenticate, async (ctx) => {
    ok(ctx, await uow.repos.branches.listActive());
  });

  // Pencarian direktori cabang (filter kota, provinsi, nama)
  router.get("/api/v1/branches/directory", async (ctx) => {
    const query = validate(querySchema, queryOf(ctx));
    ok(ctx, await uow.repos.branches.listDirectory(query));
  });

  // Trigger sinkronisasi dari API resmi REI (Khusus Staf Pusat)
  router.post(
    "/api/v1/branches/sync",
    authenticate,
    authorize(P.INTEGRATION_MANAGE),
    async (ctx) => {
      const summary = await syncBranches({
        db,
        logger,
      });
      ok(ctx, summary);
    },
  );
}
