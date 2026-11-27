import { escapeLike } from "../../shared/sql.js";

const SELECT_SHIPMENT = `
  SELECT s.shipment_id, s.shipment_no, s.transaction_id, s.customer_id,
         c.full_name AS customer_name,
         s.branch_id, b.branch_code, b.name AS branch_name,
         s.courier_code, s.service_code, s.quote_id, s.order_id_ext, s.waybill_number,
         s.recipient_name, s.recipient_phone, s.recipient_address,
         s.origin_district, s.dest_district, s.product_name,
         s.product_price, s.weight_gram, s.shipping_cost, s.etd,
         s.status, s.last_manifest, s.latest_checkpoint,
         s.shipped_at, s.delivered_at,
         s.created_by, u.full_name AS created_by_name,
         s.created_at, s.updated_at
  FROM shipments s
  JOIN customers c ON c.customer_id = s.customer_id
  LEFT JOIN branches b ON b.branch_id = s.branch_id
  LEFT JOIN users u ON u.user_id = s.created_by`;

const toShipment = (row) =>
  row && {
    id: row.shipment_id,
    shipmentNo: row.shipment_no,
    transactionId: row.transaction_id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    branchId: row.branch_id,
    branchCode: row.branch_code,
    branchName: row.branch_name,
    courierCode: row.courier_code,
    serviceCode: row.service_code,
    quoteId: row.quote_id,
    orderIdExt: row.order_id_ext,
    waybillNumber: row.waybill_number,
    recipientName: row.recipient_name,
    recipientPhone: row.recipient_phone,
    recipientAddress: row.recipient_address,
    originDistrict: row.origin_district,
    destDistrict: row.dest_district,
    productName: row.product_name,
    productPrice: Number(row.product_price || 0),
    weightGram: Number(row.weight_gram || 0),
    shippingCost: Number(row.shipping_cost || 0),
    etd: row.etd,
    status: row.status,
    lastManifest: row.last_manifest || [],
    latestCheckpoint: row.latest_checkpoint,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

export function createShipmentRepository(db) {
  return Object.freeze({
    async nextShipmentNo() {
      const year = new Date().getFullYear();
      const { rows } = await db.query(
        "SELECT nextval('shipment_number_seq') AS num",
      );
      return `SHP-${year}-${String(rows[0].num).padStart(4, "0")}`;
    },

    async create({
      shipmentNo,
      transactionId,
      customerId,
      branchId,
      courierCode = "jne",
      serviceCode = "CTC23",
      quoteId,
      orderIdExt,
      waybillNumber,
      recipientName,
      recipientPhone,
      recipientAddress,
      originDistrict = "317305",
      destDistrict,
      productName = "Logam Mulia Emas",
      productPrice = 0,
      weightGram = 1000,
      shippingCost = 0,
      etd,
      status = "PREPARING",
      lastManifest = [],
      latestCheckpoint,
      shippedAt,
      createdBy,
    }) {
      const { rows } = await db.query(
        `INSERT INTO shipments (
          shipment_no, transaction_id, customer_id, branch_id,
          courier_code, service_code, quote_id, order_id_ext, waybill_number,
          recipient_name, recipient_phone, recipient_address,
          origin_district, dest_district, product_name,
          product_price, weight_gram, shipping_cost, etd,
          status, last_manifest, latest_checkpoint, shipped_at, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
          $21::jsonb, $22, $23, $24
        ) RETURNING *`,
        [
          shipmentNo,
          transactionId || null,
          customerId,
          branchId || null,
          courierCode,
          serviceCode,
          quoteId || null,
          orderIdExt || null,
          waybillNumber || null,
          recipientName,
          recipientPhone,
          recipientAddress,
          originDistrict,
          destDistrict,
          productName,
          productPrice,
          weightGram,
          shippingCost,
          etd || null,
          status,
          JSON.stringify(lastManifest),
          latestCheckpoint || null,
          shippedAt || null,
          createdBy || null,
        ],
      );
      return toShipment(rows[0]);
    },

    async findById(shipmentId) {
      const { rows } = await db.query(
        `${SELECT_SHIPMENT} WHERE s.shipment_id = $1`,
        [shipmentId],
      );
      return toShipment(rows[0]) || null;
    },

    async findByWaybill(waybillNumber) {
      const { rows } = await db.query(
        `${SELECT_SHIPMENT} WHERE s.waybill_number = $1`,
        [waybillNumber],
      );
      return toShipment(rows[0]) || null;
    },

    async findByOrderExt(orderIdExt) {
      const { rows } = await db.query(
        `${SELECT_SHIPMENT} WHERE s.order_id_ext = $1`,
        [orderIdExt],
      );
      return toShipment(rows[0]) || null;
    },

    async list({
      branchId,
      customerId,
      status,
      courierCode,
      waybill,
      search,
      page = 1,
      pageSize = 20,
    }) {
      const conditions = [];
      const values = [];

      if (branchId) {
        values.push(branchId);
        conditions.push(`s.branch_id = $${values.length}`);
      }
      if (customerId) {
        values.push(customerId);
        conditions.push(`s.customer_id = $${values.length}`);
      }
      if (status) {
        values.push(status);
        conditions.push(`s.status = $${values.length}`);
      }
      if (courierCode) {
        values.push(courierCode);
        conditions.push(`s.courier_code = $${values.length}`);
      }
      if (waybill) {
        values.push(waybill);
        conditions.push(`s.waybill_number = $${values.length}`);
      }
      if (search) {
        values.push(`%${escapeLike(search)}%`);
        conditions.push(
          `(s.shipment_no ILIKE $${values.length} OR s.waybill_number ILIKE $${values.length} OR s.recipient_name ILIKE $${values.length})`,
        );
      }

      const where =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const countRes = await db.query(
        `SELECT COUNT(*) AS total FROM shipments s ${where}`,
        values,
      );
      const total = Number.parseInt(countRes.rows[0].total, 10);

      values.push(pageSize, (page - 1) * pageSize);
      const { rows } = await db.query(
        `${SELECT_SHIPMENT} ${where} ORDER BY s.created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );

      return {
        data: rows.map(toShipment),
        meta: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize) || 1,
        },
      };
    },

    async updateStatus(
      shipmentId,
      {
        status,
        latestCheckpoint,
        lastManifest,
        deliveredAt,
        waybillNumber,
        orderIdExt,
      },
    ) {
      const sets = [];
      const values = [shipmentId];

      if (status !== undefined) {
        values.push(status);
        sets.push(`status = $${values.length}`);
      }
      if (latestCheckpoint !== undefined) {
        values.push(latestCheckpoint);
        sets.push(`latest_checkpoint = $${values.length}`);
      }
      if (lastManifest !== undefined) {
        values.push(JSON.stringify(lastManifest));
        sets.push(`last_manifest = $${values.length}::jsonb`);
      }
      if (deliveredAt !== undefined) {
        values.push(deliveredAt);
        sets.push(`delivered_at = $${values.length}`);
      }
      if (waybillNumber !== undefined) {
        values.push(waybillNumber);
        sets.push(`waybill_number = $${values.length}`);
      }
      if (orderIdExt !== undefined) {
        values.push(orderIdExt);
        sets.push(`order_id_ext = $${values.length}`);
      }

      if (sets.length === 0) return this.findById(shipmentId);

      const { rows } = await db.query(
        `UPDATE shipments SET ${sets.join(", ")} WHERE shipment_id = $1 RETURNING *`,
        values,
      );
      return toShipment(rows[0]) || null;
    },

    async getStats({ branchId } = {}) {
      const values = [];
      let where = "";
      if (branchId) {
        values.push(branchId);
        where = `WHERE branch_id = $1`;
      }

      const { rows } = await db.query(
        `SELECT
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE status = 'PREPARING') AS preparing,
           COUNT(*) FILTER (WHERE status = 'DISPATCHED') AS dispatched,
           COUNT(*) FILTER (WHERE status = 'IN_TRANSIT') AS in_transit,
           COUNT(*) FILTER (WHERE status = 'DELIVERED') AS delivered,
           COUNT(*) FILTER (WHERE status = 'RETURNED') AS returned,
           COUNT(*) FILTER (WHERE status = 'FAILED') AS failed
         FROM shipments ${where}`,
        values,
      );

      const r = rows[0] || {};
      return {
        total: Number(r.total || 0),
        preparing: Number(r.preparing || 0),
        dispatched: Number(r.dispatched || 0),
        inTransit: Number(r.in_transit || 0),
        delivered: Number(r.delivered || 0),
        returned: Number(r.returned || 0),
        failed: Number(r.failed || 0),
      };
    },
  });
}
