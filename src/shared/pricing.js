/**
 * Rumus & Domain Logic Penaksiran Emas RajaEmas.id (Pure Domain, No I/O).
 */

export const DEFAULT_BRANCH_MARGIN_PCT = 5.0; // Margin standar operasional cabang (5%)
export const MAX_KARAT = 24.0;

/**
 * Rasio kemurnian emas (0.0 sampai 1.0) berdasarkan karat (maksimal 24 Karat).
 */
export function purityRatio(karat) {
  const k = Number(karat);
  if (Number.isNaN(k) || k <= 0 || k > MAX_KARAT) {
    throw new Error(
      `Karat harus bernilai antara 0.1 dan 24. Diterima: ${karat}`,
    );
  }
  return k / MAX_KARAT;
}

/**
 * Menghitung nilai intrinsik dasar emas murni.
 * Formula: Berat (gram) * (Karat / 24) * Harga Acuan Buyback 24K per gram
 */
export function calculateBaseGoldValue(
  weightGram,
  purityKarat,
  buybackPricePerGram,
) {
  const w = Number(weightGram);
  const price = Number(buybackPricePerGram);
  if (w <= 0 || price <= 0) return 0;

  const ratio = purityRatio(purityKarat);
  return w * ratio * price;
}

/**
 * Membulatkan nominal ke ribuan rupiah terdekat (contoh: 1.250.450 -> 1.250.000).
 */
export function roundToNearestThousand(amount) {
  return Math.round(Number(amount) / 1_000) * 1_000;
}

/**
 * Menghitung harga penawaran beli (buyback offer) yang direkomendasikan sistem.
 * Formula: Nilai Dasar * (1 - Margin Cabang %) dibulatkan ke ribuan terdekat.
 */
export function calculateRecommendedOffer(
  weightGram,
  purityKarat,
  buybackPricePerGram,
  marginPct = DEFAULT_BRANCH_MARGIN_PCT,
) {
  const baseValue = calculateBaseGoldValue(
    weightGram,
    purityKarat,
    buybackPricePerGram,
  );
  const margin = Math.max(0, Math.min(100, Number(marginPct))) / 100;
  const netOffer = baseValue * (1 - margin);
  return roundToNearestThousand(netOffer);
}
