import { randomBytes } from "node:crypto";

/**
 * WhatsApp Gateway Adapter.
 * Mendukung simulasi terstruktur (default) dan koneksi HTTP ke gateway WhatsApp API
 * jika WHATSAPP_API_URL dan WHATSAPP_API_TOKEN dikonfigurasi.
 */
export function createWhatsAppAdapter({ apiUrl, apiToken, logger } = {}) {
  return Object.freeze({
    channel: "WHATSAPP",

    async send({ to, text, templateCode }) {
      if (!apiUrl || !apiToken) {
        // Mode Simulasi / Development: Catat pesan terformat ke logger
        const mockId = `wa_mock_${Date.now()}_${randomBytes(4).toString("hex")}`;
        logger?.info?.("notification.whatsapp_simulated", {
          to,
          templateCode,
          mockId,
          preview: text.slice(0, 100),
        });
        return { success: true, externalId: mockId };
      }

      try {
        const response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            recipient: to,
            message: text,
            template: templateCode,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(
            `WhatsApp API responded with ${response.status}: ${errText}`,
          );
        }

        const data = await response.json().catch(() => ({}));
        return { success: true, externalId: data.messageId ?? data.id ?? null };
      } catch (err) {
        logger?.error?.("notification.whatsapp_failed", {
          to,
          err: err.message,
        });
        return { success: false, error: err.message };
      }
    },
  });
}
