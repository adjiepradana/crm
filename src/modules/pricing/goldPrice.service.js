import {
  calculateBaseGoldValue,
  calculateRecommendedOffer,
  DEFAULT_BRANCH_MARGIN_PCT,
} from "../../shared/pricing.js";

const CACHE_TTL_SEC = 3600; // 1 jam

export function createGoldPriceService({ uow, cache, logger }) {
  const cacheKeyOf = (source) => `pricing:gold:latest:${source.toUpperCase()}`;

  const defaultPrice = (source) => ({
    id: "default",
    source: source.toUpperCase(),
    buyPrice: 1_550_000,
    buybackPrice: 1_450_000,
    effectiveAt: new Date().toISOString(),
    notes: "Default baseline price",
  });

  return Object.freeze({
    /**
     * Mengambil harga acuan emas terkini (di-cache di Redis/memory).
     */
    async getLatestPrice(source = "ANTAM") {
      const src = source.toUpperCase();
      const key = cacheKeyOf(src);

      try {
        const cached = await cache.get(key);
        if (cached) return cached;
      } catch (err) {
        logger?.warn?.("pricing.cache_read_error", { err: err.message });
      }

      const latest =
        (await uow.repos.goldPricing.getLatest(src)) ?? defaultPrice(src);

      try {
        await cache.set(key, latest, CACHE_TTL_SEC);
      } catch (err) {
        logger?.warn?.("pricing.cache_write_error", { err: err.message });
      }

      return latest;
    },

    /**
     * Memperbarui harga acuan emas harian (khusus Staf Pusat).
     */
    async setPrice(actor, input) {
      const source = (input.source ?? "ANTAM").toUpperCase();
      const result = await uow.run(async ({ goldPricing, audit }) => {
        const record = await goldPricing.insert({
          source,
          buyPrice: input.buyPrice,
          buybackPrice: input.buybackPrice,
          notes: input.notes,
          effectiveAt: input.effectiveAt
            ? new Date(input.effectiveAt)
            : new Date(),
          createdBy: actor.id,
        });

        await audit.append({
          actor,
          action: "GOLD_PRICE_UPDATED",
          entityType: "pricing",
          entityId: record.id,
          diff: { after: record },
        });

        return record;
      });

      // Update cache aktif
      const key = cacheKeyOf(source);
      await cache.set(key, result, CACHE_TTL_SEC).catch(() => {});
      logger?.info?.("pricing.price_updated", {
        source,
        buybackPrice: result.buybackPrice,
        actorId: actor.id,
      });

      return result;
    },

    /**
     * Riwayat perubahan harga emas untuk laporan & audit.
     */
    async listHistory({ source = "ANTAM", page = 1, pageSize = 20 } = {}) {
      const src = source.toUpperCase();
      const offset = (page - 1) * pageSize;
      return uow.repos.goldPricing.listHistory({
        source: src,
        limit: pageSize,
        offset,
      });
    },

    /**
     * Menghitung nilai penaksiran emas berdasarkan berat dan kadar karat.
     */
    async calculateAppraisalOffer({
      weightGram,
      purityKarat,
      marginPct = DEFAULT_BRANCH_MARGIN_PCT,
      source = "ANTAM",
    }) {
      const price = await this.getLatestPrice(source);
      const w = Number(weightGram);
      const k = Number(purityKarat);
      const margin = Number(marginPct);

      const baseValue = calculateBaseGoldValue(w, k, price.buybackPrice);
      const recommendedOffer = calculateRecommendedOffer(
        w,
        k,
        price.buybackPrice,
        margin,
      );

      return {
        source: price.source,
        effectiveAt: price.effectiveAt,
        buybackPrice24K: price.buybackPrice,
        weightGram: w,
        purityKarat: k,
        purityRatio: Number((k / 24).toFixed(4)),
        baseGoldValue: Math.round(baseValue),
        marginPct: margin,
        recommendedOffer,
      };
    },
  });
}
