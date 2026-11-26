import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGoldPriceService } from "../src/modules/pricing/goldPrice.service.js";
import {
  calculateBaseGoldValue,
  calculateRecommendedOffer,
  purityRatio,
  roundToNearestThousand,
} from "../src/shared/pricing.js";

describe("Gold Pricing Formula (Domain)", () => {
  it("calculates purity ratio based on 24K", () => {
    assert.equal(purityRatio(24), 1.0);
    assert.equal(purityRatio(18), 0.75);
    assert.equal(purityRatio(12), 0.5);
    assert.equal(purityRatio(6), 0.25);
  });

  it("rejects invalid karat values", () => {
    assert.throws(() => purityRatio(0));
    assert.throws(() => purityRatio(-5));
    assert.throws(() => purityRatio(25));
  });

  it("calculates base gold value correctly", () => {
    // 10 gram 24K @ Rp1.450.000/g = Rp14.500.000
    assert.equal(calculateBaseGoldValue(10, 24, 1_450_000), 14_500_000);

    // 10 gram 18K (75%) @ Rp1.450.000/g = Rp10.875.000
    assert.equal(calculateBaseGoldValue(10, 18, 1_450_000), 10_875_000);

    // 0 gram returns 0
    assert.equal(calculateBaseGoldValue(0, 24, 1_450_000), 0);
  });

  it("rounds amounts to the nearest thousand Rupiah", () => {
    assert.equal(roundToNearestThousand(1_250_400), 1_250_000);
    assert.equal(roundToNearestThousand(1_250_600), 1_251_000);
    assert.equal(roundToNearestThousand(1_250_000), 1_250_000);
  });

  it("calculates recommended buyback offer applying branch margin", () => {
    // 10g 24K, harga acuan Rp1.450.000, margin 5% -> Rp14.500.000 * 0.95 = Rp13.775.000
    assert.equal(calculateRecommendedOffer(10, 24, 1_450_000, 5), 13_775_000);

    // Margin 0% -> Rp14.500.000
    assert.equal(calculateRecommendedOffer(10, 24, 1_450_000, 0), 14_500_000);

    // 5.5g 22K (22/24 = 0.9167) -> 5.5 * (22/24) * 1.450.000 * 0.95 = 6.945.416 -> 6.945.000
    assert.equal(calculateRecommendedOffer(5.5, 22, 1_450_000, 5), 6_945_000);
  });
});

describe("Gold Price Service", () => {
  it("returns default baseline price when DB and cache are empty", async () => {
    const mockUow = {
      repos: {
        goldPricing: {
          getLatest: async () => null,
        },
      },
    };
    const mockCache = {
      get: async () => null,
      set: async () => {},
    };

    const service = createGoldPriceService({ uow: mockUow, cache: mockCache });
    const latest = await service.getLatestPrice("ANTAM");

    assert.equal(latest.source, "ANTAM");
    assert.equal(latest.buybackPrice, 1_450_000);
    assert.equal(latest.buyPrice, 1_550_000);
  });

  it("calculates appraisal offer breakdown accurately", async () => {
    const mockUow = {
      repos: {
        goldPricing: {
          getLatest: async () => ({
            source: "ANTAM",
            buybackPrice: 1_450_000,
            buyPrice: 1_550_000,
            effectiveAt: "2026-11-26T00:00:00Z",
          }),
        },
      },
    };
    const mockCache = {
      get: async () => null,
      set: async () => {},
    };

    const service = createGoldPriceService({ uow: mockUow, cache: mockCache });
    const calc = await service.calculateAppraisalOffer({
      weightGram: 10,
      purityKarat: 18,
      marginPct: 5,
    });

    assert.equal(calc.source, "ANTAM");
    assert.equal(calc.weightGram, 10);
    assert.equal(calc.purityKarat, 18);
    assert.equal(calc.purityRatio, 0.75);
    assert.equal(calc.baseGoldValue, 10_875_000);
    assert.equal(calc.marginPct, 5);
    // Rp10.875.000 * 0.95 = Rp10.331.250 -> rounded to 10.331.000
    assert.equal(calc.recommendedOffer, 10_331_000);
  });
});
