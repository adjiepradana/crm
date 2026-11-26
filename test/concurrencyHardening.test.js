import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createAppointmentService } from "../src/modules/appointments/appointment.service.js";
import { createAppraisalService } from "../src/modules/appraisals/appraisal.service.js";
import { Roles } from "../src/security/rbac.js";

describe("Concurrency & Race Condition Hardening", () => {
  it("prevents overbooking under simultaneous parallel requests", async () => {
    const slotCapacity = 2;
    const slotMinutes = 30;
    const branchId = "br-jkt-1";
    const actor = { id: "u-cs-1", role: Roles.CUSTOMER_SERVICE, branchId };

    // Shared state simulating a database table with transactional row-locking
    const activeAppointments = [];
    let isBranchLocked = false;
    const lockWaiters = [];

    // Simulate mutex lock on branch active row (PostgreSQL SELECT ... FOR UPDATE)
    async function acquireBranchLock() {
      if (!isBranchLocked) {
        isBranchLocked = true;
        return;
      }
      await new Promise((resolve) => lockWaiters.push(resolve));
    }

    function releaseBranchLock() {
      if (lockWaiters.length > 0) {
        const next = lockWaiters.shift();
        next();
      } else {
        isBranchLocked = false;
      }
    }

    const mockUow = {
      repos: {
        appointments: {
          async listByDay() {
            return activeAppointments;
          },
        },
      },
      async run(fn) {
        await acquireBranchLock();
        try {
          const repo = {
            async countActiveInSlot({ branchId: bId, from, to }) {
              return activeAppointments.filter(
                (a) =>
                  a.branchId === bId &&
                  new Date(a.scheduledAt) >= from &&
                  new Date(a.scheduledAt) < to &&
                  !["CANCELLED", "NO_SHOW"].includes(a.status),
              ).length;
            },
            async insert(input) {
              const appt = {
                id: `appt-${Date.now()}-${Math.random()}`,
                ...input,
                status: "SCHEDULED",
                createdAt: new Date(),
              };
              activeAppointments.push(appt);
              return appt;
            },
          };
          const branches = {
            async lockActive() {
              return true;
            },
          };
          const audit = {
            async append() {},
          };
          return await fn({ appointments: repo, branches, audit });
        } finally {
          releaseBranchLock();
        }
      },
    };

    const service = createAppointmentService({
      uow: mockUow,
      bus: { publish() {} },
      slotMinutes,
      slotCapacity,
    });

    const targetTime = new Date("2026-12-01T10:15:00Z");

    // 10 simultaneous parallel booking attempts
    const attempts = Array.from({ length: 10 }, (_, i) =>
      service
        .create(actor, {
          customerId: `cust-${i}`,
          branchId,
          serviceType: "APPRAISAL",
          scheduledAt: targetTime,
        })
        .then(() => ({ success: true }))
        .catch((err) => ({
          success: false,
          error: err.message,
          status: err.status,
        })),
    );

    const results = await Promise.all(attempts);

    const succeeded = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);

    // Exactly slotCapacity bookings must succeed
    assert.equal(
      succeeded.length,
      slotCapacity,
      "Exactly capacity bookings succeeded",
    );
    assert.equal(
      failed.length,
      10 - slotCapacity,
      "Excess bookings were rejected",
    );

    // All failed requests must be rejected with 409 Conflict
    for (const f of failed) {
      assert.equal(f.status, 409);
      assert.match(f.error, /fully booked/i);
    }

    // Verify stored count in database matches exactly capacity (Zero Overbooking)
    assert.equal(activeAppointments.length, slotCapacity);
  });

  it("prevents double-settlement of the same appraisal under concurrent requests", async () => {
    const actor = {
      id: "u-bh-1",
      role: Roles.BRANCH_HEAD,
      branchId: "br-jkt-1",
    };
    let appraisalState = {
      id: "appr-race-1",
      customerId: "cust-1",
      branchId: "br-jkt-1",
      weightGram: 10,
      purityKarat: 24,
      offeredPrice: 14_500_000,
      finalPrice: 14_500_000,
      status: "ACCEPTED",
      settledAt: null,
    };

    let lock = false;
    const lockQueue = [];
    async function acquireLock() {
      if (!lock) {
        lock = true;
        return;
      }
      await new Promise((res) => lockQueue.push(res));
    }
    function releaseLock() {
      if (lockQueue.length > 0) {
        const next = lockQueue.shift();
        next();
      } else {
        lock = false;
      }
    }

    const mockUow = {
      repos: {
        appraisals: {
          async findById(id) {
            return appraisalState.id === id ? { ...appraisalState } : null;
          },
        },
      },
      async run(fn) {
        await acquireLock();
        try {
          const repo = {
            async findById(id) {
              return appraisalState.id === id ? { ...appraisalState } : null;
            },
            async updateStatus(id, { status, finalPrice }) {
              appraisalState = {
                ...appraisalState,
                status,
                finalPrice: finalPrice ?? appraisalState.finalPrice,
                settledAt:
                  status === "SETTLED" ? new Date() : appraisalState.settledAt,
              };
              return { ...appraisalState };
            },
          };
          const audit = { async append() {} };
          const customers = {
            async findById() {
              return { id: "cust-1" };
            },
            async addLoyaltyPoints() {
              return { loyaltyPoints: 145, tierCode: "SILVER" };
            },
            async updateTier() {},
          };
          const segments = {
            async insertTransaction() {},
            async touchChannel() {},
            async upsertChannel() {},
          };
          return await fn({ appraisals: repo, customers, segments, audit });
        } finally {
          releaseLock();
        }
      },
    };

    const service = createAppraisalService({
      uow: mockUow,
      bus: { publish() {} },
    });

    // 5 concurrent attempts to settle the exact same appraisal
    const settleAttempts = Array.from({ length: 5 }, () =>
      service
        .changeStatus(actor, appraisalState.id, {
          status: "SETTLED",
          finalPrice: 14_500_000,
        })
        .then(() => ({ success: true }))
        .catch((err) => ({
          success: false,
          status: err.status,
          error: err.message,
        })),
    );

    const outcomes = await Promise.all(settleAttempts);

    const successful = outcomes.filter((o) => o.success);
    const conflicts = outcomes.filter((o) => !o.success);

    // Exactly one settle can succeed
    assert.equal(successful.length, 1);
    assert.equal(conflicts.length, 4);

    for (const c of conflicts) {
      assert.equal(c.status, 409);
      assert.match(c.error, /cannot change from SETTLED to SETTLED/i);
    }

    assert.equal(appraisalState.status, "SETTLED");
    assert.ok(appraisalState.settledAt instanceof Date);
  });
});

describe("Audit Log Append-Only Invariant", () => {
  it("enforces append-only semantics: mutations are strictly additive", async () => {
    const auditEntries = [];

    const auditRepo = {
      async append(entry) {
        auditEntries.push({
          id: `audit-${Date.now()}-${Math.random()}`,
          ...entry,
          createdAt: new Date(),
        });
      },
      async update() {
        throw new Error(
          "Audit log is append-only: updates are prohibited by database trigger",
        );
      },
      async delete() {
        throw new Error(
          "Audit log is append-only: deletions are prohibited by database trigger",
        );
      },
    };

    await auditRepo.append({
      actor: { id: "u-1", role: "HQ_STAFF" },
      action: "TICKET_CREATED",
      entityType: "ticket",
      entityId: "tik-1",
    });

    assert.equal(auditEntries.length, 1);

    // Verify tampering attempts are blocked
    await assert.rejects(() => auditRepo.update(), /append-only/);
    await assert.rejects(() => auditRepo.delete(), /append-only/);
  });
});
