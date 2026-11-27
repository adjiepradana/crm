import { Errors } from "../../core/errors.js";

/**
 * HTTP Client untuk API Ekspedisi Kurir (api.co.id).
 * Menggunakan Native Node.js fetch() tanpa library eksternal.
 */
export function createCourierClient({
  apiKey,
  baseUrl = "https://use.api.co.id",
  logger,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) {
    throw new Error("COURIER_API_KEY is required for CourierClient");
  }

  const cleanBaseUrl = baseUrl.replace(/\/+$/, "");

  async function request(path, options = {}) {
    const url = `${cleanBaseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = {
      "x-api-co-id": apiKey,
      Accept: "application/json",
      ...(options.headers || {}),
    };

    if (options.body && typeof options.body === "object") {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }

    try {
      const response = await fetchImpl(url, {
        ...options,
        headers,
        signal: options.signal || AbortSignal.timeout(15_000),
      });

      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }

      if (!response.ok) {
        const errorMsg =
          data?.message || `Courier API error (${response.status})`;
        logger?.warn?.("courier.api_error", {
          url,
          status: response.status,
          message: errorMsg,
        });
        throw Errors.badRequest(errorMsg, data);
      }

      if (data?.is_success === false) {
        logger?.warn?.("courier.business_error", {
          url,
          message: data.message,
        });
        throw Errors.badRequest(data.message || "Permintaan kurir gagal", data);
      }

      return data;
    } catch (err) {
      if (err.name === "TimeoutError" || err.name === "AbortError") {
        logger?.error?.("courier.timeout", { url });
        throw Errors.badRequest(
          "Layanan kurir tidak merespons dalam waktu 15 detik",
        );
      }
      throw err;
    }
  }

  return Object.freeze({
    /**
     * Cek tarif & dapatkan quote_id aktif
     * @param {{ originDistrict: string, destinationDistrict: string, weight?: number, senderAddressId?: string|number }}
     */
    async getRates({
      originDistrict,
      destinationDistrict,
      weight = 1000,
      senderAddressId = "198",
    }) {
      const qs = new URLSearchParams({
        destination_district_code: String(destinationDistrict),
        weight: String(weight),
      });

      // API api.co.id mengharuskan sender_address_id agar quote terhubung ke alamat fisik pengirim.
      // Jika sender_address_id disertakan, origin_district_code tidak boleh dilewatkan agar tidak menimpa pengirim.
      if (senderAddressId) {
        qs.set("sender_address_id", String(senderAddressId));
      } else if (originDistrict) {
        qs.set("origin_district_code", String(originDistrict));
      }

      const res = await request(`/courier/v2/rates?${qs.toString()}`, {
        method: "GET",
      });

      const data = res.data || {};
      const rates = (data.rates || []).map((r) => ({
        ...r,
        priceIdr: Math.round(Number(r.price || 0) / 1000),
        normalPriceIdr: Math.round(Number(r.normal_price || 0) / 1000),
      }));

      return {
        quoteId: data.quote_id,
        rates,
      };
    },

    /**
     * Buat order pengiriman otomatis ke JNE & terbitkan resi
     */
    async createOrder({
      quoteId,
      courierCode = "jne",
      serviceCode = "CTC23",
      recipientName,
      recipientPhone,
      recipientAddress,
      productName = "Logam Mulia Emas",
      productPrice = 1_000_000,
      pickedUpTime,
    }) {
      // Default jadwal pickup: besok pukul 10:00 WIB (03:00 UTC)
      const defaultPickup = new Date();
      defaultPickup.setDate(defaultPickup.getDate() + 1);
      defaultPickup.setUTCHours(3, 0, 0, 0);

      const res = await request("/courier/v1/orders", {
        method: "POST",
        body: {
          quote_id: quoteId,
          courier_code: courierCode,
          service_code: serviceCode,
          recipient_name: recipientName,
          recipient_phone: recipientPhone,
          recipient_address: recipientAddress,
          product_name: productName,
          product_price: Number(productPrice),
          picked_up_time: pickedUpTime || defaultPickup.toISOString(),
        },
      });

      return res.data || res;
    },

    /**
     * Pelacakan resi/order real-time
     */
    async trackOrder({ orderId, waybill }) {
      let path = "/courier/v1/orders/track";
      const params = new URLSearchParams();
      if (orderId) params.set("order_id", String(orderId));
      if (waybill) params.set("waybill", String(waybill));

      if (params.toString()) {
        path += `?${params.toString()}`;
      } else if (orderId) {
        path = `/courier/v1/orders/${orderId}`;
      }

      return await request(path, { method: "GET" });
    },

    /**
     * Cek sisa saldo akun ekspedisi
     */
    async getBalance() {
      const res = await request("/courier/v1/balance", { method: "GET" });
      return res.data || { balance: 0, currency: "IDR" };
    },

    /**
     * Master data lokasi provinsi
     */
    async getProvinces() {
      const res = await request("/courier/v1/locations/provinces", {
        method: "GET",
      });
      return res.data || [];
    },

    /**
     * Master data lokasi kota/kabupaten
     */
    async getCities(provinceCode) {
      const res = await request(
        `/courier/v1/locations/cities?province=${encodeURIComponent(provinceCode)}`,
        { method: "GET" },
      );
      return res.data || [];
    },

    /**
     * Master data lokasi kecamatan
     */
    async getDistricts(cityCode) {
      const res = await request(
        `/courier/v1/locations/districts?city=${encodeURIComponent(cityCode)}`,
        { method: "GET" },
      );
      return res.data || [];
    },
  });
}
