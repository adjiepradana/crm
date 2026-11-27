import { Errors } from "../../core/errors.js";
import { assertBranchAccess, branchScopeOf } from "../../shared/scope.js";

export const SHIPMENT_STATUSES = Object.freeze([
  "PREPARING",
  "DISPATCHED",
  "IN_TRANSIT",
  "DELIVERED",
  "RETURNED",
  "FAILED",
  "CANCELLED",
]);

export const COURIER_CODES = Object.freeze([
  "jne",
  "sicepat",
  "jnt",
  "sap",
  "idx",
  "lion",
]);

export function createShipmentService({
  uow,
  courierClient,
  bus,
  logger,
  config,
}) {
  const defaultOrigin = config?.courier?.defaultOriginDistrict || "317305";

  function resolveShipmentBranch(actor, requestedBranchId) {
    if (actor.branchId) {
      if (requestedBranchId && requestedBranchId !== actor.branchId) {
        throw Errors.forbidden("This record is outside your branch scope");
      }
      return actor.branchId;
    }
    return requestedBranchId ?? null;
  }

  return Object.freeze({
    /**
     * Hitung tarif ongkos kirim real-time & peroleh quote_id
     */
    async checkRates({
      originDistrict = defaultOrigin,
      destinationDistrict,
      weight = 1000,
      senderAddressId,
    }) {
      if (!destinationDistrict) {
        throw Errors.badRequest("destinationDistrict wajib diisi");
      }
      return await courierClient.getRates({
        originDistrict,
        destinationDistrict,
        weight,
        senderAddressId,
      });
    },

    /**
     * Buat order pengiriman otomatis ke kurir (JNE) & simpan resi ke DB
     */
    async createShipment(actor, input) {
      const branchId = resolveShipmentBranch(actor, input.branchId);

      const customer = await uow.repos.customers.findById(input.customerId);
      if (!customer) throw Errors.notFound("Customer");

      const shipmentNo = await uow.repos.shipments.nextShipmentNo();

      // Panggil API kurir untuk penerbitan order & resi
      let courierOrderResult;
      try {
        courierOrderResult = await courierClient.createOrder({
          quoteId: input.quoteId,
          courierCode: input.courierCode || "jne",
          serviceCode: input.serviceCode || "CTC23",
          recipientName: input.recipientName,
          recipientPhone: input.recipientPhone,
          recipientAddress: input.recipientAddress,
          productName: input.productName || "Logam Mulia Emas",
          productPrice: input.productPrice || 1_000_000,
          pickedUpTime: input.pickedUpTime,
        });
      } catch (err) {
        logger?.error?.("shipment.courier_order_failed", {
          error: err.message,
          input,
        });
        throw err;
      }

      // Ekstrak waybill / AWB & Order ID eksternal
      const orderIdExt = String(
        courierOrderResult?.order_id ||
          courierOrderResult?.id ||
          courierOrderResult?.order_number ||
          "",
      );
      const waybillNumber =
        courierOrderResult?.waybill ||
        courierOrderResult?.waybill_number ||
        courierOrderResult?.tracking_number ||
        courierOrderResult?.awb ||
        null;

      const initialStatus = waybillNumber ? "DISPATCHED" : "PREPARING";
      const initialManifest = [
        {
          date: new Date().toISOString(),
          desc: "Order pengiriman emas dibuat di sistem CRM RajaEmas.id",
          location: "HUB RAJAEMAS",
        },
      ];

      if (waybillNumber) {
        initialManifest.push({
          date: new Date().toISOString(),
          desc: `Resi otomatis diterbitkan via ${input.courierCode?.toUpperCase() || "JNE"}: ${waybillNumber}`,
          location: "JNE LOGISTICS",
        });
      }

      const shipment = await uow.run(async ({ shipments, audit }) => {
        const created = await shipments.create({
          shipmentNo,
          transactionId: input.transactionId || null,
          customerId: input.customerId,
          branchId,
          courierCode: input.courierCode || "jne",
          serviceCode: input.serviceCode || "CTC23",
          quoteId: input.quoteId,
          orderIdExt,
          waybillNumber,
          recipientName: input.recipientName,
          recipientPhone: input.recipientPhone,
          recipientAddress: input.recipientAddress,
          originDistrict: input.originDistrict || defaultOrigin,
          destDistrict: input.destDistrict,
          productName: input.productName || "Logam Mulia Emas",
          productPrice: input.productPrice || 1_000_000,
          weightGram: input.weightGram || 1000,
          shippingCost: input.shippingCost || 0,
          etd: input.etd || null,
          status: initialStatus,
          lastManifest: initialManifest,
          latestCheckpoint: initialManifest[initialManifest.length - 1].desc,
          shippedAt: waybillNumber ? new Date() : null,
          createdBy: actor.id,
        });

        await audit.record({
          actorId: actor.id,
          action: "shipment.created",
          entityType: "shipments",
          entityId: created.id,
          payloadDiff: {
            shipmentNo,
            waybillNumber,
            orderIdExt,
            status: initialStatus,
          },
        });

        return created;
      });

      // Publikasikan event ke EventBus untuk notifikasi otomatis
      bus?.publish?.("shipment.created", { shipment, customer });

      return shipment;
    },

    /**
     * Dapatkan detail pengiriman berdasarkan ID
     */
    async getShipment(actor, shipmentId) {
      const shipment = await uow.repos.shipments.findById(shipmentId);
      if (!shipment) throw Errors.notFound("Shipment");
      assertBranchAccess(actor, shipment.branchId);
      return shipment;
    },

    /**
     * Lacak resi publik / customer tracking
     */
    async getShipmentByWaybill(waybillNumber) {
      if (!waybillNumber) throw Errors.badRequest("Nomor resi wajib diisi");
      const shipment = await uow.repos.shipments.findByWaybill(waybillNumber);
      if (!shipment) {
        throw Errors.notFound(`Pengiriman dengan resi ${waybillNumber}`);
      }
      return shipment;
    },

    /**
     * Sinkronisasi live status manifest dari gateway JNE / api.co.id
     */
    async syncTracking(actor, shipmentId) {
      const shipment = await uow.repos.shipments.findById(shipmentId);
      if (!shipment) throw Errors.notFound("Shipment");
      assertBranchAccess(actor, shipment.branchId);

      // Panggil tracking API ekspedisi
      let trackRes;
      try {
        trackRes = await courierClient.trackOrder({
          orderId: shipment.orderIdExt,
          waybill: shipment.waybillNumber,
        });
      } catch (err) {
        logger?.warn?.("shipment.sync_tracking_failed", {
          shipmentId,
          error: err.message,
        });
        return shipment; // Tetap kembalikan data lokal jika API eksternal belum update
      }

      const trackData = trackRes?.data || trackRes || {};
      const manifests = trackData?.manifest || trackData?.history || [];
      const extStatus = (
        trackData?.status ||
        trackData?.current_status ||
        ""
      ).toUpperCase();

      let mappedStatus = shipment.status;
      let deliveredAt = shipment.deliveredAt;

      if (
        extStatus.includes("DELIVERED") ||
        extStatus.includes("SUCCEEDED") ||
        extStatus.includes("SELESAI")
      ) {
        mappedStatus = "DELIVERED";
        deliveredAt = deliveredAt || new Date();
      } else if (
        extStatus.includes("TRANSIT") ||
        extStatus.includes("ON_PROCESS") ||
        extStatus.includes("SHIPPED")
      ) {
        mappedStatus = "IN_TRANSIT";
      } else if (
        extStatus.includes("RETURN") ||
        extStatus.includes("RETUR") ||
        extStatus.includes("UNDELIV")
      ) {
        mappedStatus = "RETURNED";
      }

      const formattedManifest = manifests.length
        ? manifests.map((m) => ({
            date:
              m.date || m.created_at || m.timestamp || new Date().toISOString(),
            desc: m.desc || m.description || m.note || m.status || "",
            location: m.location || m.city || "",
          }))
        : shipment.lastManifest;

      const latestCheckpoint = formattedManifest.length
        ? formattedManifest[formattedManifest.length - 1].desc
        : shipment.latestCheckpoint;

      const updated = await uow.run(async ({ shipments, audit }) => {
        const res = await shipments.updateStatus(shipmentId, {
          status: mappedStatus,
          latestCheckpoint,
          lastManifest: formattedManifest,
          deliveredAt,
          waybillNumber:
            trackData.waybill ||
            trackData.waybill_number ||
            shipment.waybillNumber,
        });

        await audit.record({
          actorId: actor.id,
          action: "shipment.synced",
          entityType: "shipments",
          entityId: shipmentId,
          payloadDiff: {
            oldStatus: shipment.status,
            newStatus: mappedStatus,
            latestCheckpoint,
          },
        });

        return res;
      });

      return updated;
    },

    /**
     * Daftar seluruh pengiriman dengan filter & paginasi
     */
    async list(actor, query = {}) {
      const scopedBranch = branchScopeOf(actor);
      return await uow.repos.shipments.list({
        branchId: scopedBranch ?? query.branchId,
        customerId: query.customerId,
        status: query.status,
        courierCode: query.courierCode,
        waybill: query.waybill,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      });
    },

    /**
     * Statistik ringkasan pengiriman
     */
    async getStats(actor) {
      const scopedBranch = branchScopeOf(actor);
      return await uow.repos.shipments.getStats({
        branchId: scopedBranch,
      });
    },

    /**
     * Master lokasi (provinsi / kota / kecamatan)
     */
    async getLocations({ type = "provinces", province, city }) {
      if (type === "provinces") {
        return await courierClient.getProvinces();
      }
      if (type === "cities" && province) {
        return await courierClient.getCities(province);
      }
      if (type === "districts" && city) {
        return await courierClient.getDistricts(city);
      }
      return [];
    },

    /**
     * Sisa saldo kurir
     */
    async getBalance() {
      return await courierClient.getBalance();
    },
  });
}
