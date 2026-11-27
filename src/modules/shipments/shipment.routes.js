import { actorOf, queryOf } from "../../core/http/context.js";
import { created, ok } from "../../core/http/response.js";
import { v, validate } from "../../core/validation.js";
import { Permissions as P } from "../../security/rbac.js";
import { COURIER_CODES, SHIPMENT_STATUSES } from "./shipment.service.js";

const idParams = v.object({ id: v.uuid({ required: true }) });

const listSchema = v.object({
  branchId: v.uuid(),
  customerId: v.uuid(),
  status: v.oneOf(SHIPMENT_STATUSES),
  courierCode: v.oneOf(COURIER_CODES),
  waybill: v.string(),
  search: v.string({ max: 100 }),
  page: v.integer({ min: 1, default: 1 }),
  pageSize: v.integer({ min: 1, max: 100, default: 20 }),
});

const ratesSchema = v.object({
  originDistrict: v.string({ min: 3, max: 16 }),
  destinationDistrict: v.string({ required: true, min: 3, max: 16 }),
  weight: v.integer({ min: 1, max: 50_000, default: 1000 }),
  senderAddressId: v.string({ max: 32 }),
});

const createSchema = v.object({
  customerId: v.uuid({ required: true }),
  branchId: v.uuid(),
  transactionId: v.uuid(),
  quoteId: v.string({ required: true, min: 5 }),
  courierCode: v.oneOf(COURIER_CODES, { default: "jne" }),
  serviceCode: v.string({ required: true, min: 2, max: 32 }),
  recipientName: v.string({ required: true, min: 2, max: 120 }),
  recipientPhone: v.string({ required: true, min: 8, max: 32 }),
  recipientAddress: v.string({ required: true, min: 5, max: 500 }),
  originDistrict: v.string({ min: 3, max: 16 }),
  destDistrict: v.string({ required: true, min: 3, max: 16 }),
  productName: v.string({ max: 200, default: "Logam Mulia Emas" }),
  productPrice: v.number({ min: 0, default: 1_000_000 }),
  weightGram: v.number({ min: 1, max: 50_000, default: 1000 }),
  shippingCost: v.number({ min: 0, default: 0 }),
  etd: v.string({ max: 32 }),
  pickedUpTime: v.string({ max: 64 }),
});

const locationsSchema = v.object({
  type: v.oneOf(["provinces", "cities", "districts"], {
    default: "provinces",
  }),
  province: v.string({ max: 16 }),
  city: v.string({ max: 16 }),
});

export function registerShipmentRoutes(router, { shipments, guard }) {
  const { authenticate, authorize, idempotency } = guard;

  // Cek tarif ongkir real-time
  router.get(
    "/api/v1/shipments/rates",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      const query = validate(ratesSchema, queryOf(ctx));
      const res = await shipments.checkRates(query);
      ok(ctx, res);
    },
  );

  // Buat order pengiriman otomatis ke JNE & terbitkan resi
  router.post(
    "/api/v1/shipments",
    authenticate,
    authorize(P.SHIPMENT_WRITE),
    idempotency,
    async (ctx) => {
      const payload = validate(createSchema, ctx.body);
      const createdShipment = await shipments.createShipment(
        actorOf(ctx),
        payload,
      );
      created(ctx, createdShipment);
    },
  );

  // Daftar pengiriman dengan filter & pagination
  router.get(
    "/api/v1/shipments",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      const query = validate(listSchema, queryOf(ctx));
      const list = await shipments.list(actorOf(ctx), query);
      ok(ctx, list);
    },
  );

  // Statistik pengiriman gerai / pusat
  router.get(
    "/api/v1/shipments/stats",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      const stats = await shipments.getStats(actorOf(ctx));
      ok(ctx, stats);
    },
  );

  // Sisa saldo kurir
  router.get(
    "/api/v1/shipments/balance",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      const balance = await shipments.getBalance();
      ok(ctx, balance);
    },
  );

  // Master data lokasi (provinsi / kota / kecamatan)
  router.get(
    "/api/v1/shipments/locations",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      const query = validate(locationsSchema, queryOf(ctx));
      const locations = await shipments.getLocations(query);
      ok(ctx, locations);
    },
  );

  // Detail pengiriman internal
  router.get(
    "/api/v1/shipments/:id",
    authenticate,
    authorize(P.SHIPMENT_READ),
    async (ctx) => {
      validate(idParams, ctx.params);
      const shipment = await shipments.getShipment(actorOf(ctx), ctx.params.id);
      ok(ctx, shipment);
    },
  );

  // Sinkronisasi status & manifest pelacakan dari gateway JNE
  router.post(
    "/api/v1/shipments/:id/sync",
    authenticate,
    authorize(P.SHIPMENT_WRITE),
    async (ctx) => {
      validate(idParams, ctx.params);
      const synced = await shipments.syncTracking(actorOf(ctx), ctx.params.id);
      ok(ctx, synced);
    },
  );

  // Pelacakan resi publik (bisa diakses nasabah atau tracking page)
  router.get("/api/v1/shipments/track/:waybill", async (ctx) => {
    const waybill = ctx.params?.waybill?.trim();
    const result = await shipments.getShipmentByWaybill(waybill);
    ok(ctx, result);
  });
}
