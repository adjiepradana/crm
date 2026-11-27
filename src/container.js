import { createCache } from "./infra/cache.js";
import { createDatabase } from "./infra/database.js";
import { createEventBus } from "./infra/eventBus.js";
import { buildRepositories } from "./infra/repositories.js";
import { createUnitOfWork } from "./infra/unitOfWork.js";
import { createAppointmentService } from "./modules/appointments/appointment.service.js";
import { createAppraisalService } from "./modules/appraisals/appraisal.service.js";
import { createAuthService } from "./modules/auth/auth.service.js";
import { createCustomerIntake } from "./modules/customers/customer.intake.js";
import { createCustomerService } from "./modules/customers/customer.service.js";
import { createCustomerTransfer } from "./modules/customers/customer.transfer.js";
import { createHealth } from "./modules/health/health.js";
import { createIntegrationService } from "./modules/integrations/integration.service.js";
import { createInteractionService } from "./modules/interactions/interaction.service.js";
import { createEmailAdapter } from "./modules/notifications/adapters/email.adapter.js";
import { createWhatsAppAdapter } from "./modules/notifications/adapters/whatsapp.adapter.js";
import { createNotificationService } from "./modules/notifications/notification.service.js";
import { createPartnerService } from "./modules/partner/partner.service.js";
import { createGoldPriceService } from "./modules/pricing/goldPrice.service.js";
import { createSegmentService } from "./modules/segments/segment.service.js";
import { createCourierClient } from "./modules/shipments/courier.client.js";
import { createShipmentService } from "./modules/shipments/shipment.service.js";
import { createTicketService } from "./modules/tickets/ticket.service.js";
import { createUserService } from "./modules/users/user.service.js";
import {
  COMMERCE_EVENT,
  OMNICHANNEL_EVENTS,
} from "./modules/webhooks/webhook.routes.js";
import { createBlindIndexer, createPiiCipher } from "./security/crypto.js";
import { createTokenService } from "./security/token.js";

/**
 * Composition root: satu-satunya tempat dependensi dirakit.
 * Other layers receive dependencies as parameters (easy to test and swap).
 */
export async function buildContainer(config, logger) {
  const db = createDatabase(config.db, logger);
  const cache = await createCache({ redisUrl: config.redisUrl, logger });
  const bus = await createEventBus({ redisUrl: config.redisUrl, logger });

  if (cache.kind === "memory" && config.cluster.workers > 1) {
    logger.warn("cache.memory_with_cluster", {
      hint: "Set REDIS_URL so sessions, rate limits and idempotency are shared across workers",
    });
  }

  const uow = createUnitOfWork(db, buildRepositories);
  const pii = createPiiCipher(config.security.piiKey);
  const blindIndex = createBlindIndexer(config.security.blindIndexKey);
  const tokens = createTokenService({
    secret: config.security.tokenSecret,
    ttlSec: config.security.tokenTtlSec,
  });

  const customers = createCustomerService({ uow, pii, blindIndex });
  const auth = createAuthService({ uow, tokens, cache });
  const intake = createCustomerIntake({ uow, customers, blindIndex });
  const whatsapp = createWhatsAppAdapter({
    apiUrl: process.env.WHATSAPP_API_URL,
    apiToken: process.env.WHATSAPP_API_TOKEN,
    logger,
  });
  const email = createEmailAdapter({
    apiUrl: process.env.EMAIL_API_URL,
    apiKey: process.env.EMAIL_API_KEY,
    logger,
  });
  const notifications = createNotificationService({
    uow,
    pii,
    whatsapp,
    email,
    logger,
  });
  const pricing = createGoldPriceService({ uow, cache, logger });

  const courierClient = createCourierClient({
    apiKey: config.courier.apiKey,
    baseUrl: config.courier.baseUrl,
    logger,
  });
  const shipments = createShipmentService({
    uow,
    courierClient,
    bus,
    logger,
    config,
  });

  const services = Object.freeze({
    auth,
    users: createUserService({ uow, auth }),
    customers,
    interactions: createInteractionService({
      uow,
      customers,
      blindIndex,
      logger,
    }),
    appointments: createAppointmentService({
      uow,
      bus,
      ...config.appointments,
    }),
    appraisals: createAppraisalService({ uow, bus, pricing }),
    notifications,
    pricing,
    tickets: createTicketService({ uow, bus, logger }),
    shipments,
    segments: createSegmentService({ uow, customers, intake, logger }),
    customerTransfer: createCustomerTransfer({
      uow,
      customers,
      pii,
      blindIndex,
    }),
    partner: createPartnerService({ uow, pii, blindIndex }),
    integrations: createIntegrationService({
      uow,
      pii,
      bus,
      logger,
      intake,
      allowPrivateHosts: config.integrations.allowPrivateHosts,
    }),
  });

  bus.subscribe(OMNICHANNEL_EVENTS.INBOUND, (event) =>
    services.interactions.recordInboundMessage(event),
  );
  bus.subscribe(COMMERCE_EVENT, (event) =>
    services.segments.ingestCommerceEvent(event),
  );
  bus.subscribe(OMNICHANNEL_EVENTS.STATUS, (event) =>
    logger.info("omnichannel.delivery_status", {
      eventId: event.eventId,
      status: event.status,
    }),
  );
  bus.subscribe("appointment.created", ({ appointment }) =>
    services.notifications.handleAppointmentConfirmed(appointment),
  );
  bus.subscribe("appointment.confirmed", ({ appointment }) =>
    services.notifications.handleAppointmentConfirmed(appointment),
  );
  bus.subscribe("appraisal.settled", ({ appraisal, loyalty }) =>
    services.notifications.handleBuybackReceipt({ appraisal, loyalty }),
  );
  bus.subscribe("ticket.escalated", ({ ticketId, reason }) =>
    logger.warn("ticket.sla_breach_escalated", { ticketId, reason }),
  );
  bus.subscribe("shipment.created", async ({ shipment, customer }) => {
    logger.info("shipment.created_event", {
      shipmentId: shipment.id,
      waybill: shipment.waybillNumber,
      customer: customer?.fullName,
    });
    if (shipment.recipientPhone && shipment.waybillNumber) {
      try {
        const text = `Halo Bapak/Ibu ${shipment.recipientName}, pesanan emas Anda (${shipment.productName}) telah berhasil diproses untuk pengiriman via JNE Express.\n\nNomor Resi: ${shipment.waybillNumber}\nLayanan: ${shipment.serviceCode}\nEstimasi Tiba: ${shipment.etd || "1-2 hari"}\n\nLacak status pengiriman Anda di CRM RajaEmas.id: http://${config.http.host}:${config.http.port}/#/shipments?waybill=${shipment.waybillNumber}\n\nTerima kasih telah mempercayai Raja Emas Indonesia.`;
        await whatsapp.send({
          to: shipment.recipientPhone,
          text,
          templateCode: "SHIPMENT_DISPATCHED",
        });
      } catch (err) {
        logger.warn("shipment.notification_failed", { error: err.message });
      }
    }
  });

  return Object.freeze({
    config,
    logger,
    db,
    cache,
    bus,
    uow,
    services,
    health: createHealth({ db, cache }),

    async dispose() {
      await bus.drain();
      await Promise.allSettled([db.close(), cache.close()]);
    },
  });
}
