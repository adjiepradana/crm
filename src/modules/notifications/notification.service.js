import { PII_CONTEXT } from "../customers/customer.service.js";
import { renderMessage, TEMPLATES } from "./templates.js";

export function createNotificationService({
  uow,
  pii,
  whatsapp,
  email,
  logger,
}) {
  const { notifications, customers, branches } = uow.repos;

  async function resolveCustomerContact(customerId) {
    const raw = await customers.findEncryptedPii(customerId);
    if (!raw) return null;
    const profile = await customers.findById(customerId);
    const phone = pii.decrypt(raw.phone, PII_CONTEXT.phone);
    return {
      fullName: profile.fullName,
      phone,
      email: profile.email,
      preferredChannel: profile.preferredChannel,
      tierCode: profile.tierCode,
      loyaltyPoints: profile.loyaltyPoints,
    };
  }

  return Object.freeze({
    /**
     * Mengirimkan notifikasi konfirmasi janji temu via WhatsApp/Email.
     */
    async handleAppointmentConfirmed(appointment) {
      try {
        const contact = await resolveCustomerContact(appointment.customerId);
        if (!contact || !contact.phone) {
          logger?.warn?.("notification.missing_contact", {
            appointmentId: appointment.id,
          });
          return;
        }

        const branch = await branches.findById(appointment.branchId);
        const text = renderMessage(TEMPLATES.APPOINTMENT_CONFIRMED, {
          customerName: contact.fullName,
          serviceType: appointment.serviceType,
          branchName: branch?.name,
          branchCode: branch?.code,
          branchTimezone: branch?.timezone,
          scheduledAt: appointment.scheduledAt,
        });

        // Pilih adapter berdasarkan preferensi nasabah (WHATSAPP default, EMAIL opsional)
        const isEmail =
          contact.preferredChannel === "EMAIL" && Boolean(contact.email);
        const adapter = isEmail ? email : whatsapp;
        const recipient = isEmail ? contact.email : contact.phone;
        const channel = isEmail ? "EMAIL" : "WHATSAPP";

        // Catat ke notification_logs (PENDING)
        const log = await notifications.insert({
          customerId: appointment.customerId,
          channel,
          recipient,
          templateCode: TEMPLATES.APPOINTMENT_CONFIRMED,
          status: "PENDING",
          payload: { appointmentId: appointment.id },
        });

        // Kirim melalui adapter terkait
        const result = await adapter.send({
          to: recipient,
          subject: "Konfirmasi Janji Temu - RajaEmas.id",
          text,
          templateCode: TEMPLATES.APPOINTMENT_CONFIRMED,
        });

        await notifications.updateStatus(log.id, {
          status: result.success ? "SENT" : "FAILED",
          errorMessage: result.error ?? null,
          externalMsgId: result.externalId ?? null,
        });

        logger?.info?.("notification.appointment_sent", {
          logId: log.id,
          customerId: appointment.customerId,
          success: result.success,
        });
      } catch (err) {
        logger?.error?.("notification.appointment_error", {
          appointmentId: appointment.id,
          err: err.message,
        });
      }
    },

    /**
     * Mengirimkan tanda terima digital transaksi buyback setelah berstatus SETTLED.
     */
    async handleBuybackReceipt({ appraisal, loyalty }) {
      try {
        const contact = await resolveCustomerContact(appraisal.customerId);
        if (!contact || !contact.phone) {
          logger?.warn?.("notification.missing_contact", {
            appraisalId: appraisal.id,
          });
          return;
        }

        const text = renderMessage(TEMPLATES.BUYBACK_RECEIPT, {
          customerName: contact.fullName,
          appraisalId: appraisal.id,
          itemDescription: appraisal.itemDescription,
          weightGram: appraisal.weightGram,
          purityKarat: appraisal.purityKarat,
          finalPrice: appraisal.finalPrice,
          pointsAwarded: loyalty?.pointsAwarded ?? 0,
          loyaltyBalance: loyalty?.balance ?? contact.loyaltyPoints,
          tierCode: loyalty?.tierCode ?? contact.tierCode,
        });

        const isEmail =
          contact.preferredChannel === "EMAIL" && Boolean(contact.email);
        const adapter = isEmail ? email : whatsapp;
        const recipient = isEmail ? contact.email : contact.phone;
        const channel = isEmail ? "EMAIL" : "WHATSAPP";

        const log = await notifications.insert({
          customerId: appraisal.customerId,
          channel,
          recipient,
          templateCode: TEMPLATES.BUYBACK_RECEIPT,
          status: "PENDING",
          payload: {
            appraisalId: appraisal.id,
            finalPrice: appraisal.finalPrice,
          },
        });

        const result = await adapter.send({
          to: recipient,
          subject: "Tanda Terima Transaksi Buyback - RajaEmas.id",
          text,
          templateCode: TEMPLATES.BUYBACK_RECEIPT,
        });

        await notifications.updateStatus(log.id, {
          status: result.success ? "SENT" : "FAILED",
          errorMessage: result.error ?? null,
          externalMsgId: result.externalId ?? null,
        });

        logger?.info?.("notification.buyback_receipt_sent", {
          logId: log.id,
          customerId: appraisal.customerId,
          success: result.success,
        });
      } catch (err) {
        logger?.error?.("notification.buyback_receipt_error", {
          appraisalId: appraisal.id,
          err: err.message,
        });
      }
    },

    /**
     * Membaca riwayat notifikasi untuk profil nasabah.
     */
    async listByCustomer(actor, customerId, { limit, offset } = {}) {
      return notifications.listByCustomer(customerId, { limit, offset });
    },
  });
}
