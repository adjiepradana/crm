/**
 * Template pesan notifikasi keluar (WhatsApp / Email).
 */

export const TEMPLATES = Object.freeze({
  APPOINTMENT_CONFIRMED: "APPOINTMENT_CONFIRMED",
  BUYBACK_RECEIPT: "BUYBACK_RECEIPT",
});

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDatetimeId(isoString, timeZone = "Asia/Jakarta") {
  const d = new Date(isoString);
  return d.toLocaleString("id-ID", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function renderMessage(templateCode, data) {
  switch (templateCode) {
    case TEMPLATES.APPOINTMENT_CONFIRMED: {
      const tz = data.branchTimezone ?? data.timezone ?? "Asia/Jakarta";
      const timeStr = data.scheduledAt
        ? formatDatetimeId(data.scheduledAt, tz)
        : "-";
      return [
        `Halo *${data.customerName}*,`,
        `Terima kasih telah membuat janji temu di *RajaEmas.id*.`,
        ``,
        `📋 *Rincian Kunjungan Anda:*`,
        `• Layanan: ${data.serviceType ?? "Layanan Gerai"}`,
        `• Gerai: ${data.branchName ?? "Gerai RajaEmas"} (${data.branchCode ?? ""})`,
        `• Jadwal: ${timeStr}`,
        ``,
        `Mohon hadir tepat waktu dengan membawa KTP dan perhiasan emas yang akan ditaksir. Jika ingin mengubah jadwal, silakan hubungi kami.`,
      ].join("\n");
    }

    case TEMPLATES.BUYBACK_RECEIPT: {
      const priceStr = formatRupiah(data.finalPrice ?? 0);
      return [
        `Halo *${data.customerName}*,`,
        `Transaksi buyback emas Anda di *RajaEmas.id* telah berhasil diselesaikan.`,
        ``,
        `🧾 *Tanda Terima Digital:*`,
        `• No. Taksir: ${data.appraisalId}`,
        `• Spesifikasi: ${data.itemDescription ?? "Emas"} (${data.weightGram}g, ${data.purityKarat}K)`,
        `• Dana Dicairkan: *${priceStr}*`,
        `• Poin Loyalitas: +${data.pointsAwarded ?? 0} poin (Saldo: ${data.loyaltyBalance ?? 0} poin - Tier ${data.tierCode ?? "REGULER"})`,
        ``,
        `Terima kasih telah mempercayakan transaksi emas Anda kepada RajaEmas.id!`,
      ].join("\n");
    }

    default:
      throw new Error(`Unknown notification template: ${templateCode}`);
  }
}
