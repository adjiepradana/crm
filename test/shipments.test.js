import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCourierClient } from "../src/modules/shipments/courier.client.js";
import { createShipmentService } from "../src/modules/shipments/shipment.service.js";
import { can, Permissions as P, Roles } from "../src/security/rbac.js";

function createMockUow(initialShipments = [], initialCustomers = []) {
  const shipmentStore = new Map(initialShipments.map((s) => [s.id, { ...s }]));
  const customerStore = new Map(initialCustomers.map((c) => [c.id, { ...c }]));
  const auditLogs = [];

  const shipmentRepo = {
    async nextShipmentNo() {
      return `SHP-2026-${String(shipmentStore.size + 1).padStart(4, "0")}`;
    },
    async create(s) {
      const id = s.id || `ship-${Date.now()}-${Math.random()}`;
      const newShipment = { ...s, id, createdAt: new Date() };
      shipmentStore.set(id, newShipment);
      return newShipment;
    },
    async findById(id) {
      return shipmentStore.get(id) || null;
    },
    async findByWaybill(waybill) {
      for (const s of shipmentStore.values()) {
        if (s.waybillNumber === waybill) return s;
      }
      return null;
    },
    async findByOrderExt(orderIdExt) {
      for (const s of shipmentStore.values()) {
        if (s.orderIdExt === orderIdExt) return s;
      }
      return null;
    },
    async list({ branchId, customerId, status, courierCode, waybill, search }) {
      const list = Array.from(shipmentStore.values()).filter((s) => {
        if (branchId && s.branchId !== branchId) return false;
        if (customerId && s.customerId !== customerId) return false;
        if (status && s.status !== status) return false;
        if (courierCode && s.courierCode !== courierCode) return false;
        if (waybill && s.waybillNumber !== waybill) return false;
        if (search) {
          const q = search.toLowerCase();
          const matchNo = s.shipmentNo?.toLowerCase().includes(q);
          const matchAwb = s.waybillNumber?.toLowerCase().includes(q);
          const matchRec = s.recipientName?.toLowerCase().includes(q);
          if (!matchNo && !matchAwb && !matchRec) return false;
        }
        return true;
      });
      return {
        data: list,
        meta: { page: 1, pageSize: 20, total: list.length, totalPages: 1 },
      };
    },
    async updateStatus(
      id,
      { status, latestCheckpoint, lastManifest, deliveredAt, waybillNumber },
    ) {
      const current = shipmentStore.get(id);
      if (!current) return null;
      const updated = {
        ...current,
        status: status !== undefined ? status : current.status,
        latestCheckpoint:
          latestCheckpoint !== undefined
            ? latestCheckpoint
            : current.latestCheckpoint,
        lastManifest:
          lastManifest !== undefined ? lastManifest : current.lastManifest,
        deliveredAt:
          deliveredAt !== undefined ? deliveredAt : current.deliveredAt,
        waybillNumber:
          waybillNumber !== undefined ? waybillNumber : current.waybillNumber,
        updatedAt: new Date(),
      };
      shipmentStore.set(id, updated);
      return updated;
    },
    async getStats({ branchId } = {}) {
      const all = Array.from(shipmentStore.values()).filter(
        (s) => !branchId || s.branchId === branchId,
      );
      return {
        total: all.length,
        preparing: all.filter((s) => s.status === "PREPARING").length,
        dispatched: all.filter((s) => s.status === "DISPATCHED").length,
        inTransit: all.filter((s) => s.status === "IN_TRANSIT").length,
        delivered: all.filter((s) => s.status === "DELIVERED").length,
        returned: all.filter((s) => s.status === "RETURNED").length,
        failed: all.filter((s) => s.status === "FAILED").length,
      };
    },
  };

  const customerRepo = {
    async findById(id) {
      return customerStore.get(id) || null;
    },
  };

  const auditRepo = {
    async record(entry) {
      auditLogs.push({ ...entry, timestamp: new Date() });
    },
  };

  return {
    repos: {
      shipments: shipmentRepo,
      customers: customerRepo,
      audit: auditRepo,
    },
    auditLogs,
    async run(work) {
      return await work({
        shipments: shipmentRepo,
        customers: customerRepo,
        audit: auditRepo,
      });
    },
  };
}

describe("Courier Client (api.co.id Gateway)", () => {
  it("fetches rates and normalises price from cents/satuan to IDR", async () => {
    const mockFetch = async (url) => {
      assert.ok(url.includes("/courier/v2/rates"));
      return {
        ok: true,
        json: async () => ({}),
        text: async () =>
          JSON.stringify({
            is_success: true,
            data: {
              quote_id: "quote-test-123",
              rates: [
                {
                  courier_code: "jne",
                  courier_name: "JNE Express",
                  service_code: "CTC23",
                  service_name: "CTC",
                  price: 8400000,
                  normal_price: 10000000,
                  etd: "1-2",
                },
                {
                  courier_code: "sicepat",
                  courier_name: "SiCepat",
                  service_code: "HALU",
                  service_name: "Harga Mulai Lima Ribu",
                  price: 5512500,
                  normal_price: 7000000,
                  etd: "2-3",
                },
              ],
            },
          }),
      };
    };

    const client = createCourierClient({
      apiKey: "test-api-key",
      fetchImpl: mockFetch,
    });

    const res = await client.getRates({
      originDistrict: "317305",
      destinationDistrict: "317301",
      weight: 1000,
    });

    assert.equal(res.quoteId, "quote-test-123");
    assert.equal(res.rates.length, 2);
    assert.equal(res.rates[0].priceIdr, 8400); // 8400000 / 1000 = 8400
    assert.equal(res.rates[0].normalPriceIdr, 10000);
    assert.equal(res.rates[1].priceIdr, 5513); // Math.round(5512500 / 1000)
  });

  it("submits order with correct payload and returns order data", async () => {
    let capturedBody = null;
    let capturedHeaders = null;

    const mockFetch = async (url, options) => {
      assert.ok(url.includes("/courier/v1/orders"));
      capturedBody = JSON.parse(options.body);
      capturedHeaders = options.headers;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            is_success: true,
            message: "Success",
            data: {
              order_id: "ord-8899",
              waybill: "JNE998877665544",
              courier: "jne",
              status: "PICKUP_SCHEDULED",
            },
          }),
      };
    };

    const client = createCourierClient({
      apiKey: "JVWcXS0BXeWB3qfXsegMrIbYjOu68NziAH5gK5R0K5pZx1ohV6",
      fetchImpl: mockFetch,
    });

    const res = await client.createOrder({
      quoteId: "quote-fresh-999",
      courierCode: "jne",
      serviceCode: "CTC23",
      recipientName: "Budi Santoso",
      recipientPhone: "081234567890",
      recipientAddress: "Jl. Daan Mogot No. 10",
      productName: "Logam Mulia Antam 10g",
      productPrice: 14500000,
    });

    assert.equal(
      capturedHeaders["x-api-co-id"],
      "JVWcXS0BXeWB3qfXsegMrIbYjOu68NziAH5gK5R0K5pZx1ohV6",
    );
    assert.equal(capturedBody.quote_id, "quote-fresh-999");
    assert.equal(capturedBody.product_name, "Logam Mulia Antam 10g");
    assert.equal(capturedBody.product_price, 14500000);
    assert.equal(res.waybill, "JNE998877665544");
    assert.equal(res.order_id, "ord-8899");
  });

  it("checks courier account balance", async () => {
    const mockFetch = async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          is_success: true,
          data: { balance: 33250, currency: "IDR" },
        }),
    });

    const client = createCourierClient({
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });

    const bal = await client.getBalance();
    assert.equal(bal.balance, 33250);
    assert.equal(bal.currency, "IDR");
  });
});

describe("Shipment Service - Full Integration Lifecycle", () => {
  const customerId = "11111111-2222-3333-4444-555555555555";
  const hqActor = { id: "user-hq-1", role: Roles.HQ_STAFF, branchId: null };

  it("creates gold shipment, generates AWB, and emits event", async () => {
    const uow = createMockUow(
      [],
      [{ id: customerId, fullName: "Ibu Hartono", tierCode: "GOLD" }],
    );

    const publishedEvents = [];
    const bus = {
      publish: (name, payload) => publishedEvents.push({ name, payload }),
    };

    const courierClient = {
      async createOrder() {
        return {
          order_id: "ORD-JNE-1001",
          waybill: "JNE8822001199",
          status: "DISPATCHED",
        };
      },
    };

    const service = createShipmentService({
      uow,
      courierClient,
      bus,
      config: { courier: { defaultOriginDistrict: "317305" } },
    });

    const shipment = await service.createShipment(hqActor, {
      customerId,
      quoteId: "quote-sample-777",
      courierCode: "jne",
      serviceCode: "CTC23",
      recipientName: "Ibu Hartono",
      recipientPhone: "0811223344",
      recipientAddress: "Jl. Diponegoro No. 45",
      destDistrict: "317101",
      productName: "Logam Mulia Antam CertiCard 25g",
      productPrice: 36250000,
      weightGram: 1000,
      shippingCost: 8400,
      etd: "1-2",
    });

    assert.ok(shipment.id);
    assert.equal(shipment.shipmentNo, "SHP-2026-0001");
    assert.equal(shipment.waybillNumber, "JNE8822001199");
    assert.equal(shipment.orderIdExt, "ORD-JNE-1001");
    assert.equal(shipment.status, "DISPATCHED");
    assert.equal(shipment.productPrice, 36250000);

    // Event bus verification
    assert.equal(publishedEvents.length, 1);
    assert.equal(publishedEvents[0].name, "shipment.created");
    assert.equal(
      publishedEvents[0].payload.shipment.waybillNumber,
      "JNE8822001199",
    );

    // Audit log verification
    assert.equal(uow.auditLogs.length, 1);
    assert.equal(uow.auditLogs[0].action, "shipment.created");
  });

  it("enforces branch scoping for branch staff", async () => {
    const branchStaff = {
      id: "user-branch-1",
      role: Roles.BRANCH_HEAD,
      branchId: "branch-a",
    };

    const uow = createMockUow(
      [
        {
          id: "ship-other-branch",
          branchId: "branch-b",
          shipmentNo: "SHP-2026-0002",
          status: "IN_TRANSIT",
        },
      ],
      [{ id: customerId, fullName: "Budi" }],
    );

    const service = createShipmentService({
      uow,
      courierClient: {},
      bus: { publish: () => {} },
      config: { courier: { defaultOriginDistrict: "317305" } },
    });

    await assert.rejects(
      async () => await service.getShipment(branchStaff, "ship-other-branch"),
      (err) => err.status === 403,
    );
  });

  it("looks up shipment by waybill number", async () => {
    const uow = createMockUow(
      [
        {
          id: "ship-101",
          waybillNumber: "JNE0192837465",
          shipmentNo: "SHP-2026-0101",
          recipientName: "Citra Dewi",
          status: "IN_TRANSIT",
        },
      ],
      [],
    );

    const service = createShipmentService({
      uow,
      courierClient: {},
      bus: { publish: () => {} },
    });

    const res = await service.getShipmentByWaybill("JNE0192837465");
    assert.equal(res.id, "ship-101");
    assert.equal(res.recipientName, "Citra Dewi");

    await assert.rejects(
      async () => await service.getShipmentByWaybill("INVALID_RESI"),
      (err) => err.status === 404,
    );
  });

  it("syncs tracking updates status and manifests from courier gateway", async () => {
    const uow = createMockUow(
      [
        {
          id: "ship-202",
          waybillNumber: "JNE77665544",
          orderIdExt: "ORD-999",
          status: "IN_TRANSIT",
          branchId: null,
          lastManifest: [],
        },
      ],
      [],
    );

    const courierClient = {
      async trackOrder({ waybill }) {
        assert.equal(waybill, "JNE77665544");
        return {
          is_success: true,
          data: {
            status: "DELIVERED",
            history: [
              {
                date: "2026-11-26 10:00:00",
                desc: "DELIVERED TO CITRA DEWI",
                location: "JAKARTA",
              },
            ],
          },
        };
      },
    };

    const service = createShipmentService({
      uow,
      courierClient,
      bus: { publish: () => {} },
    });

    const updated = await service.syncTracking(hqActor, "ship-202");
    assert.equal(updated.status, "DELIVERED");
    assert.equal(updated.latestCheckpoint, "DELIVERED TO CITRA DEWI");
    assert.equal(updated.lastManifest.length, 1);
  });

  it("calculates shipment statistics correctly", async () => {
    const uow = createMockUow([
      { id: "1", status: "PREPARING" },
      { id: "2", status: "DISPATCHED" },
      { id: "3", status: "IN_TRANSIT" },
      { id: "4", status: "DELIVERED" },
      { id: "5", status: "DELIVERED" },
      { id: "6", status: "RETURNED" },
    ]);

    const service = createShipmentService({
      uow,
      courierClient: {},
      bus: { publish: () => {} },
    });

    const stats = await service.getStats(hqActor);
    assert.equal(stats.total, 6);
    assert.equal(stats.preparing, 1);
    assert.equal(stats.dispatched, 1);
    assert.equal(stats.inTransit, 1);
    assert.equal(stats.delivered, 2);
    assert.equal(stats.returned, 1);
  });
});

describe("Shipment RBAC Permissions Matrix", () => {
  it("allows HQ_STAFF, BRANCH_HEAD, and CUSTOMER_SERVICE to manage shipments", () => {
    assert.equal(can(Roles.HQ_STAFF, P.SHIPMENT_READ), true);
    assert.equal(can(Roles.HQ_STAFF, P.SHIPMENT_WRITE), true);

    assert.equal(can(Roles.BRANCH_HEAD, P.SHIPMENT_READ), true);
    assert.equal(can(Roles.BRANCH_HEAD, P.SHIPMENT_WRITE), true);

    assert.equal(can(Roles.CUSTOMER_SERVICE, P.SHIPMENT_READ), true);
    assert.equal(can(Roles.CUSTOMER_SERVICE, P.SHIPMENT_WRITE), true);

    assert.equal(can(Roles.APPRAISER, P.SHIPMENT_READ), true);
    assert.equal(can(Roles.APPRAISER, P.SHIPMENT_WRITE), false);
  });
});
