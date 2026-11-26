import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferTimezone } from "../src/modules/branches/branch.sync.js";

describe("Branch Synchronizer & Timezone Inference", () => {
  it("infers WIB (Asia/Jakarta) for Java and Sumatra branches", () => {
    assert.equal(
      inferTimezone("DKI Jakarta", "Kota Jakarta Utara"),
      "Asia/Jakarta",
    );
    assert.equal(inferTimezone("Jawa Barat", "Kota Bandung"), "Asia/Jakarta");
    assert.equal(inferTimezone("Jawa Timur", "Kota Surabaya"), "Asia/Jakarta");
    assert.equal(inferTimezone("Sumatera Utara", "Kota Medan"), "Asia/Jakarta");
  });

  it("infers WITA (Asia/Makassar) for Bali, Sulawesi, and Kalimantan branches", () => {
    assert.equal(inferTimezone("Bali", "Denpasar"), "Asia/Makassar");
    assert.equal(
      inferTimezone("Sulawesi Selatan", "Makassar"),
      "Asia/Makassar",
    );
    assert.equal(inferTimezone("Sulawesi Utara", "Manado"), "Asia/Makassar");
    assert.equal(
      inferTimezone("Kalimantan Selatan", "Banjarmasin"),
      "Asia/Makassar",
    );
    assert.equal(
      inferTimezone("Kalimantan Timur", "Samarinda"),
      "Asia/Makassar",
    );
    assert.equal(
      inferTimezone("Nusa Tenggara Barat", "Mataram"),
      "Asia/Makassar",
    );
  });

  it("infers WIT (Asia/Jayapura) for Papua and Maluku branches", () => {
    assert.equal(inferTimezone("Papua", "Kota Jayapura"), "Asia/Jayapura");
    assert.equal(inferTimezone("Papua Barat", "Manokwari"), "Asia/Jayapura");
    assert.equal(inferTimezone("Maluku", "Kota Ambon"), "Asia/Jayapura");
  });

  it("falls back to WIB (Asia/Jakarta) when location is unknown or empty", () => {
    assert.equal(inferTimezone(null, null), "Asia/Jakarta");
    assert.equal(inferTimezone("", ""), "Asia/Jakarta");
  });
});
