import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  renderMessage,
  TEMPLATES,
} from "../src/modules/notifications/templates.js";
import { createBranchRepository } from "../src/modules/branches/branch.repository.js";

describe("Multi-Timezone Per Gerai Cabang (WIB, WITA, WIT)", () => {
  it("formats appointment notification in WIB for Jakarta branch", () => {
    // 2026-12-01 10:00 UTC = 17:00 WIB
    const text = renderMessage(TEMPLATES.APPOINTMENT_CONFIRMED, {
      customerName: "Budi Santoso",
      serviceType: "APPRAISAL",
      branchName: "RajaEmas Jakarta Pusat",
      branchCode: "JKT01",
      branchTimezone: "Asia/Jakarta",
      scheduledAt: "2026-12-01T10:00:00Z",
    });

    assert.match(text, /RajaEmas Jakarta Pusat/);
    assert.match(text, /JKT01/);
    assert.match(text, /WIB/);
    assert.match(text, /17\.00/);
  });

  it("formats appointment notification in WITA for Bali/Makassar branch", () => {
    // 2026-12-01 10:00 UTC = 18:00 WITA (UTC+8)
    const text = renderMessage(TEMPLATES.APPOINTMENT_CONFIRMED, {
      customerName: "I Made Sudirga",
      serviceType: "CONSULTATION",
      branchName: "RajaEmas Denpasar",
      branchCode: "DPS01",
      branchTimezone: "Asia/Makassar",
      scheduledAt: "2026-12-01T10:00:00Z",
    });

    assert.match(text, /I Made Sudirga/);
    assert.match(text, /RajaEmas Denpasar/);
    assert.match(text, /DPS01/);
    assert.match(text, /WITA/);
    assert.match(text, /18\.00/);
  });

  it("formats appointment notification in WIT for Jayapura branch", () => {
    // 2026-12-01 10:00 UTC = 19:00 WIT (UTC+9)
    const text = renderMessage(TEMPLATES.APPOINTMENT_CONFIRMED, {
      customerName: "Yohanes Wenda",
      serviceType: "BUYBACK",
      branchName: "RajaEmas Jayapura",
      branchCode: "DJJ01",
      branchTimezone: "Asia/Jayapura",
      scheduledAt: "2026-12-01T10:00:00Z",
    });

    assert.match(text, /Yohanes Wenda/);
    assert.match(text, /RajaEmas Jayapura/);
    assert.match(text, /DJJ01/);
    assert.match(text, /WIT/);
    assert.match(text, /19\.00/);
  });

  it("branch repository accurately maps timezone with Asia/Jakarta fallback", async () => {
    const mockDb = {
      async query(sql, params) {
        if (sql.includes("ORDER BY branch_code")) {
          return {
            rows: [
              {
                branch_id: "b-1",
                branch_code: "JKT01",
                name: "Jakarta",
                region: "DKI",
                timezone: "Asia/Jakarta",
              },
              {
                branch_id: "b-2",
                branch_code: "DPS01",
                name: "Denpasar",
                region: "Bali",
                timezone: "Asia/Makassar",
              },
              {
                branch_id: "b-3",
                branch_code: "DJJ01",
                name: "Jayapura",
                region: "Papua",
                timezone: "Asia/Jayapura",
              },
              {
                branch_id: "b-4",
                branch_code: "OLD01",
                name: "Old Branch",
                region: "Java",
                timezone: null,
              }, // Null test
            ],
          };
        }
        if (sql.includes("WHERE branch_id = $1")) {
          return {
            rows: [
              {
                branch_id: params[0],
                branch_code: "DPS01",
                name: "Denpasar",
                region: "Bali",
                timezone: "Asia/Makassar",
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    const repo = createBranchRepository(mockDb);
    const branches = await repo.listActive();

    assert.equal(branches.length, 4);
    assert.equal(branches[0].timezone, "Asia/Jakarta");
    assert.equal(branches[1].timezone, "Asia/Makassar");
    assert.equal(branches[2].timezone, "Asia/Jayapura");
    assert.equal(branches[3].timezone, "Asia/Jakarta"); // Fallback works

    const dps = await repo.findById("b-2");
    assert.equal(dps.timezone, "Asia/Makassar");
  });
});
