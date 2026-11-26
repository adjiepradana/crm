import { randomBytes } from "node:crypto";

/**
 * Transaksional Email Adapter.
 * Mendukung simulasi terstruktur (default) dan koneksi HTTP/SMTP transaksional.
 */
export function createEmailAdapter({ apiUrl, apiKey, logger } = {}) {
  return Object.freeze({
    channel: "EMAIL",

    async send({ to, subject, text, templateCode }) {
      if (!apiUrl || !apiKey) {
        // Mode Simulasi / Development
        const mockId = `email_mock_${Date.now()}_${randomBytes(4).toString("hex")}`;
        logger?.info?.("notification.email_simulated", {
          to,
          subject,
          templateCode,
          mockId,
        });
        return { success: true, externalId: mockId };
      }

      try {
        const response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            to,
            subject,
            text,
            template: templateCode,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(
            `Email API responded with ${response.status}: ${errText}`,
          );
        }

        const data = await response.json().catch(() => ({}));
        return { success: true, externalId: data.messageId ?? data.id ?? null };
      } catch (err) {
        logger?.error?.("notification.email_failed", { to, err: err.message });
        return { success: false, error: err.message };
      }
    },
  });
}
