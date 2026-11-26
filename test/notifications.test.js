import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmailAdapter } from "../src/modules/notifications/adapters/email.adapter.js";
import { createWhatsAppAdapter } from "../src/modules/notifications/adapters/whatsapp.adapter.js";
import { createNotificationService } from "../src/modules/notifications/notification.service.js";
import {
  renderMessage,
  TEMPLATES,
} from "../src/modules/notifications/templates.js";

describe("Notification Templates", () => {
  it("renders APPOINTMENT_CONFIRMED with customer and branch details", () => {
    const text = renderMessage(TEMPLATES.APPOINTMENT_CONFIRMED, {
      customerName: "Budi Santoso",
      serviceType: "APPRAISAL",
      branchName: "RajaEmas Jakarta Pusat",
      branchCode: "JKT01",
      scheduledAt: "2026-12-01T10:00:00Z",
    });

    assert.match(text, /Halo \*Budi Santoso\*/);
    assert.match(text, /RajaEmas Jakarta Pusat/);
    assert.match(text, /JKT01/);
    assert.match(text, /APPRAISAL/);
  });

  it("renders BUYBACK_RECEIPT with item and loyalty details", () => {
    const text = renderMessage(TEMPLATES.BUYBACK_RECEIPT, {
      customerName: "Siti Rahmawati",
      appraisalId: "appr-12345",
      itemDescription: "Kalung Emas 22K",
      weightGram: 10.5,
      purityKarat: 22,
      finalPrice: 10_500_000,
      pointsAwarded: 105,
      loyaltyBalance: 350,
      tierCode: "SILVER",
    });

    assert.match(text, /Halo \*Siti Rahmawati\*/);
    assert.match(text, /Kalung Emas 22K/);
    assert.match(text, /10\.5g/);
    assert.match(text, /22K/);
    assert.match(text, /Rp\s*10\.500\.000/);
    assert.match(text, /\+105 poin/);
    assert.match(text, /SILVER/);
  });
});

describe("Notification Adapters (Mock Mode)", () => {
  it("whatsapp adapter sends simulated messages with unique external ID", async () => {
    const adapter = createWhatsAppAdapter();
    const res = await adapter.send({
      to: "+6281234567890",
      text: "Test message",
      templateCode: "TEST",
    });

    assert.equal(res.success, true);
    assert.match(res.externalId, /^wa_mock_/);
  });

  it("email adapter sends simulated messages with unique external ID", async () => {
    const adapter = createEmailAdapter();
    const res = await adapter.send({
      to: "customer@example.com",
      subject: "Halo",
      text: "Test email",
      templateCode: "TEST",
    });

    assert.equal(res.success, true);
    assert.match(res.externalId, /^email_mock_/);
  });
});

describe("Notification Service", () => {
  it("handles appointment confirmation and records logs", async () => {
    const insertedLogs = [];
    const updatedLogs = [];

    const mockUow = {
      repos: {
        customers: {
          findEncryptedPii: async () => ({ phone: "enc_phone" }),
          findById: async () => ({
            fullName: "Dewi Lestari",
            preferredChannel: "WHATSAPP",
          }),
        },
        branches: {
          findById: async () => ({ name: "RajaEmas Bandung", code: "BDG01" }),
        },
        notifications: {
          insert: async (record) => {
            const entry = { id: "notif-1", ...record };
            insertedLogs.push(entry);
            return entry;
          },
          updateStatus: async (id, statusData) => {
            updatedLogs.push({ id, ...statusData });
          },
        },
      },
    };

    const mockPii = {
      decrypt: () => "+6281234567803",
    };

    const whatsapp = createWhatsAppAdapter();
    const service = createNotificationService({
      uow: mockUow,
      pii: mockPii,
      whatsapp,
    });

    await service.handleAppointmentConfirmed({
      id: "app-999",
      customerId: "cust-1",
      branchId: "branch-1",
      serviceType: "BUYBACK",
      scheduledAt: "2026-11-30T14:00:00Z",
    });

    assert.equal(insertedLogs.length, 1);
    assert.equal(insertedLogs[0].recipient, "+6281234567803");
    assert.equal(insertedLogs[0].templateCode, TEMPLATES.APPOINTMENT_CONFIRMED);

    assert.equal(updatedLogs.length, 1);
    assert.equal(updatedLogs[0].status, "SENT");
  });

  it("handles buyback receipt and records logs", async () => {
    const insertedLogs = [];
    const updatedLogs = [];

    const mockUow = {
      repos: {
        customers: {
          findEncryptedPii: async () => ({ phone: "enc_phone" }),
          findById: async () => ({
            fullName: "Ahmad Dahlan",
            loyaltyPoints: 120,
            tierCode: "REGULER",
          }),
        },
        notifications: {
          insert: async (record) => {
            const entry = { id: "notif-2", ...record };
            insertedLogs.push(entry);
            return entry;
          },
          updateStatus: async (id, statusData) => {
            updatedLogs.push({ id, ...statusData });
          },
        },
      },
    };

    const mockPii = {
      decrypt: () => "+6281299998888",
    };

    const whatsapp = createWhatsAppAdapter();
    const service = createNotificationService({
      uow: mockUow,
      pii: mockPii,
      whatsapp,
    });

    await service.handleBuybackReceipt({
      appraisal: {
        id: "appr-777",
        customerId: "cust-2",
        itemDescription: "Gelang Emas",
        weightGram: 5,
        purityKarat: 18,
        finalPrice: 4_500_000,
      },
      loyalty: {
        pointsAwarded: 45,
        balance: 165,
        tierCode: "REGULER",
      },
    });

    assert.equal(insertedLogs.length, 1);
    assert.equal(insertedLogs[0].recipient, "+6281299998888");
    assert.equal(insertedLogs[0].templateCode, TEMPLATES.BUYBACK_RECEIPT);

    assert.equal(updatedLogs.length, 1);
    assert.equal(updatedLogs[0].status, "SENT");
  });
});
