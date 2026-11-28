import { api } from "../api.js";
import { h, icon, openModal, table, toast } from "../dom.js";
import { dateTime, rupiah } from "../format.js";

const STATUS_OPTIONS = [
  ["", "Semua Status"],
  ["PREPARING", "Menyiapkan Paket"],
  ["DISPATCHED", "Resi Terbit"],
  ["IN_TRANSIT", "Dalam Perjalanan"],
  ["DELIVERED", "Paket Terkirim"],
  ["RETURNED", "Retur / Kembali"],
];

const STATUS_META = {
  PREPARING: { label: "Menyiapkan Paket", tone: "warning", dot: "#f59e0b" },
  DISPATCHED: { label: "Resi Terbit", tone: "brand", dot: "#d4af37" },
  IN_TRANSIT: { label: "Dalam Perjalanan", tone: "info", dot: "#3b82f6" },
  DELIVERED: { label: "Terkirim Sukses", tone: "success", dot: "#10b981" },
  RETURNED: { label: "Retur / Kembali", tone: "danger", dot: "#ef4444" },
  FAILED: { label: "Gagal Kirim", tone: "danger", dot: "#ef4444" },
  CANCELLED: { label: "Dibatalkan", tone: "neutral", dot: "#6b7280" },
};

const PRESET_DISTRICTS = [
  { code: "317305", name: "Kebon Jeruk, Jakarta Barat (Pusat REI)" },
  { code: "317301", name: "Cengkareng, Jakarta Barat" },
  { code: "317101", name: "Gambir, Jakarta Pusat" },
  { code: "317401", name: "Tebet, Jakarta Selatan" },
  { code: "327301", name: "Bandung, Jawa Barat" },
  { code: "357801", name: "Surabaya, Jawa Timur" },
  { code: "517101", name: "Denpasar, Bali" },
  { code: "337401", name: "Semarang, Jawa Tengah" },
  { code: "127501", name: "Medan, Sumatera Utara" },
];

const WEIGHT_PRESETS = [
  { label: "1 g", value: 1 },
  { label: "5 g", value: 5 },
  { label: "10 g", value: 10 },
  { label: "25 g", value: 25 },
  { label: "50 g", value: 50 },
  { label: "100 g", value: 100 },
  { label: "1.000 g (1 kg)", value: 1000 },
];

function kpiCard(iconName, label, value, fullValue = value) {
  const isCurrency = typeof value === "string" && value.includes("Rp");
  return h(
    "div",
    { class: "card kpi" },
    h(
      "div",
      { class: "kpi__head" },
      h("div", { class: "kpi__label" }, label),
      h("span", { class: "kpi__icon" }, icon(iconName)),
    ),
    h(
      "div",
      {
        class: `kpi__value ${isCurrency ? "kpi__value--currency" : ""}`,
        title: fullValue,
      },
      value,
    ),
  );
}

export async function renderShipments(view, { user, branches, can }) {
  const results = h("div", { class: "card" });
  const statsContainer = h("div", { class: "kpis" });

  const statusSelect = h(
    "select",
    { class: "select select--compact", "aria-label": "Filter status" },
    STATUS_OPTIONS.map(([val, label]) => h("option", { value: val }, label)),
  );

  const searchInput = h("input", {
    type: "search",
    class: "input",
    style: "min-width: 220px;",
    placeholder: "Cari No Resi / AWB / Penerima…",
    "aria-label": "Pencarian pengiriman",
  });

  const branchSelect = user.branchId
    ? null
    : h(
        "select",
        { class: "select select--compact", "aria-label": "Filter cabang" },
        h("option", { value: "" }, "Semua Cabang"),
        branches.map((b) =>
          h("option", { value: b.id }, `${b.code} — ${b.name}`),
        ),
      );

  async function syncTracking(shipment, onDone) {
    try {
      toast(
        `Menyinkronkan status resi ${shipment.waybillNumber || shipment.shipmentNo}…`,
      );
      const res = await api(`/shipments/${shipment.id}/sync`, {
        method: "POST",
      });
      const updated = res.data;
      toast(
        `Status terbaru: ${STATUS_META[updated.status]?.label || updated.status}`,
      );
      await load();
      if (onDone) onDone(updated);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function showTrackingModal(shipment) {
    const isDelivered = shipment.status === "DELIVERED";
    const isInTransit =
      shipment.status === "IN_TRANSIT" || shipment.status === "DISPATCHED";
    const isDispatched = shipment.status !== "PREPARING";
    const statusMeta = STATUS_META[shipment.status] || {
      label: shipment.status,
      tone: "neutral",
      dot: "#9ca3af",
    };

    const content = h("div", { class: "tracking-modal-content" }, [
      h("div", { class: "tracking-header" }, [
        h("div", { class: "tracking-meta" }, [
          h("div", { class: "tracking-awb" }, [
            icon("barcode"),
            h("strong", {}, shipment.waybillNumber || "Menunggu Resi"),
            shipment.waybillNumber
              ? h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn--compact btn--ghost",
                    title: "Salin No Resi",
                    onclick: () => {
                      navigator.clipboard.writeText(shipment.waybillNumber);
                      toast("Nomor resi berhasil disalin!");
                    },
                  },
                  [icon("copy"), " Salin Resi"],
                )
              : null,
          ]),
          h("p", { class: "text-muted", style: "margin: 4px 0 0 0;" }, [
            `${shipment.courierCode?.toUpperCase() || "JNE"} Express • Layanan: `,
            h("strong", {}, shipment.serviceCode || "CTC"),
            ` • Estimasi Tiba: ${shipment.etd || "1-2"} hr`,
          ]),
        ]),
        h("div", { class: "tracking-status-badge" }, [
          h("span", { class: `status-pill status-pill--${statusMeta.tone}` }, [
            h("span", {
              class: "status-pill__dot",
              style: `background-color: ${statusMeta.dot};`,
            }),
            statusMeta.label,
          ]),
        ]),
      ]),

      // Progress Steps Visualizer
      h("div", { class: "tracking-stepper" }, [
        h("div", { class: "tracking-step is-active" }, [
          h("div", { class: "step-icon" }, icon("file-invoice")),
          h("span", {}, "Order Dibuat"),
        ]),
        h(
          "div",
          { class: `tracking-step ${isDispatched ? "is-active" : ""}` },
          [
            h("div", { class: "step-icon" }, icon("box")),
            h("span", {}, "Resi Terbit"),
          ],
        ),
        h(
          "div",
          {
            class: `tracking-step ${isInTransit || isDelivered ? "is-active" : ""}`,
          },
          [
            h("div", { class: "step-icon" }, icon("truck-fast")),
            h("span", {}, "Dalam Perjalanan"),
          ],
        ),
        h(
          "div",
          {
            class: `tracking-step ${isDelivered ? "is-active is-success" : ""}`,
          },
          [
            h("div", { class: "step-icon" }, icon("circle-check")),
            h("span", {}, "Terkirim"),
          ],
        ),
      ]),

      // Detail Penerima & Paket
      h("div", { class: "tracking-details-card" }, [
        h("div", { class: "tracking-col" }, [
          h(
            "span",
            { class: "text-muted text-xs font-semibold uppercase" },
            "Data Penerima",
          ),
          h("strong", { style: "font-size: 15px;" }, shipment.recipientName),
          h(
            "p",
            { class: "text-xs", style: "margin: 2px 0;" },
            shipment.recipientPhone,
          ),
          h(
            "p",
            { class: "text-xs text-muted", style: "margin: 0; line-height: 1.4;" },
            shipment.recipientAddress,
          ),
        ]),
        h("div", { class: "tracking-col" }, [
          h(
            "span",
            { class: "text-muted text-xs font-semibold uppercase" },
            "Spesifikasi Paket Emas",
          ),
          h("strong", { style: "font-size: 15px;" }, shipment.productName),
          h(
            "p",
            { class: "text-xs", style: "margin: 2px 0;" },
            `Nilai Deklarasi: ${rupiah(shipment.productPrice)} • Berat: ${shipment.weightGram}g`,
          ),
          h(
            "p",
            { class: "text-xs text-muted", style: "margin: 0;" },
            `Ongkos Kirim: ${rupiah(shipment.shippingCost)}`,
          ),
        ]),
      ]),

      // Manifest Timeline
      h("div", { class: "tracking-manifest" }, [
        h("div", { class: "manifest-title" }, [
          icon("clock-rotate-left"),
          " Linimasa Checkpoint JNE Express",
        ]),
        h(
          "ul",
          { class: "manifest-list" },
          (shipment.lastManifest || []).map((m) =>
            h("li", { class: "manifest-item" }, [
              h("div", { class: "manifest-dot" }),
              h("div", { class: "manifest-body" }, [
                h("p", { class: "manifest-desc" }, m.desc),
                h("div", { class: "manifest-sub" }, [
                  h("span", { class: "manifest-date" }, dateTime(m.date)),
                  m.location
                    ? h("span", { class: "manifest-loc" }, [
                        icon("location-dot"),
                        ` ${m.location}`,
                      ])
                    : null,
                ]),
              ]),
            ]),
          ),
        ),
      ]),
    ]);

    const modal = openModal({
      title: `Lacak Pengiriman Emas — ${shipment.shipmentNo}`,
      body: content,
      wide: true,
      actions: [
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost",
            onclick: () =>
              syncTracking(shipment, (updated) => {
                modal.close();
                showTrackingModal(updated);
              }),
          },
          [icon("rotate"), " Sinkronkan Status JNE"],
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--primary",
            onclick: () => modal.close(),
          },
          "Tutup",
        ),
      ],
    });
  }

  async function openCreateShipmentModal() {
    let quoteData = null;
    let selectedRate = null;
    let selectedCustomerId = null;

    // Load registered customers for friendly dropdown
    let customers = [];
    try {
      const custRes = await api("/customers?pageSize=100");
      customers = custRes.data || [];
    } catch {
      customers = [];
    }

    const customerSelect = h(
      "select",
      { class: "select", required: true },
      h("option", { value: "" }, "— Pilih Nasabah Pemilik Emas —"),
      customers.map((c) =>
        h(
          "option",
          { value: c.id },
          `${c.fullName} (${c.phoneMasked || c.email || "Tanpa kontak"}) — Tier ${c.tierCode}`,
        ),
      ),
      h("option", { value: "MANUAL" }, "+ Input Customer ID / Nasabah Manual"),
    );

    const manualCustInput = h("input", {
      class: "input",
      style: "display: none; margin-top: 8px;",
      placeholder: "Masukkan UUID Nasabah Manual",
    });

    const custSelectedBanner = h("div", {
      class: "cust-selected-card",
      style: "display: none;",
    });

    const recipientNameInput = h("input", {
      class: "input",
      placeholder: "Nama lengkap penerima emas",
      required: true,
    });
    const recipientPhoneInput = h("input", {
      class: "input",
      placeholder: "08xxxxxxxxxx (Nomor aktif untuk notifikasi resi WA)",
      required: true,
    });
    const recipientAddressInput = h("textarea", {
      class: "input",
      rows: 2,
      placeholder: "Alamat lengkap pengiriman (Jalan, No. Rumah, RT/RW, Kelurahan, Kota, Kode Pos)",
      required: true,
    });

    // Auto-prefill recipient when customer is selected
    customerSelect.addEventListener("change", () => {
      const val = customerSelect.value;
      if (!val) {
        selectedCustomerId = null;
        custSelectedBanner.style.display = "none";
        manualCustInput.style.display = "none";
        return;
      }

      if (val === "MANUAL") {
        selectedCustomerId = null;
        manualCustInput.style.display = "block";
        custSelectedBanner.style.display = "none";
        return;
      }

      manualCustInput.style.display = "none";
      const chosen = customers.find((c) => c.id === val);
      if (chosen) {
        selectedCustomerId = chosen.id;
        recipientNameInput.value = chosen.fullName || "";
        if (chosen.phoneMasked) {
          recipientPhoneInput.placeholder = chosen.phoneMasked;
        }
        custSelectedBanner.style.display = "flex";
        custSelectedBanner.replaceChildren(
          h("div", { class: "flex items-center gap-2" }, [
            icon("user-check", { class: "text-gold" }),
            h("strong", {}, chosen.fullName),
            h("span", { class: "text-muted text-xs" }, `• Tier ${chosen.tierCode}`),
          ]),
          h("span", { class: "badge badge--success" }, "Nasabah Terverifikasi"),
        );
      }
    });

    const originDistrictSelect = h(
      "select",
      { class: "select" },
      PRESET_DISTRICTS.map((d) =>
        h("option", { value: d.code }, `${d.name} (${d.code})`),
      ),
    );

    const destDistrictSelect = h(
      "select",
      { class: "select" },
      PRESET_DISTRICTS.filter((d) => d.code !== "317305").map((d) =>
        h("option", { value: d.code }, `${d.name} (${d.code})`),
      ),
    );

    const productNameInput = h("input", {
      class: "input",
      value: "Logam Mulia Antam CertiCard 10 Gram",
      required: true,
    });
    const productPriceInput = h("input", {
      class: "input",
      type: "number",
      value: 14500000,
      required: true,
    });
    const weightGramInput = h("input", {
      class: "input",
      type: "number",
      value: 1000,
      required: true,
    });

    // Quick Weight Preset Buttons
    const weightPresets = h(
      "div",
      { class: "weight-presets" },
      WEIGHT_PRESETS.map((p) => {
        const btn = h(
          "button",
          {
            type: "button",
            class: `btn-preset ${p.value === 1000 ? "is-active" : ""}`,
            onclick: () => {
              weightGramInput.value = p.value;
              weightPresets
                .querySelectorAll(".btn-preset")
                .forEach((el) => el.classList.remove("is-active"));
              btn.classList.add("is-active");
            },
          },
          p.label,
        );
        return btn;
      }),
    );

    const ratesResultsDiv = h("div", { class: "rates-results-area" }, [
      h(
        "div",
        { class: "text-center text-muted text-xs py-3" },
        "Klik tombol 'Cek Tarif Real-time' di atas untuk memuat daftar layanan & ongkir JNE Express.",
      ),
    ]);

    const checkRatesBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn--compact btn--gold",
        onclick: async () => {
          try {
            checkRatesBtn.disabled = true;
            checkRatesBtn.replaceChildren(
              icon("spinner", { class: "fa-spin" }),
              " Menghitung tarif…",
            );

            const res = await api("/shipments/rates", {
              query: {
                senderAddressId: "198",
                originDistrict: originDistrictSelect.value,
                destinationDistrict: destDistrictSelect.value,
                weight: weightGramInput.value || 1000,
              },
            });

            quoteData = res.data;
            const rates = quoteData.rates || [];

            ratesResultsDiv.replaceChildren(
              h("div", { class: "rates-header flex justify-between items-center" }, [
                h(
                  "span",
                  { class: "text-xs font-semibold text-gold uppercase" },
                  `Tarif Tersedia (Quote ID: ${quoteData.quoteId.slice(0, 8)}…)`,
                ),
                h(
                  "span",
                  { class: "text-muted text-xs" },
                  `${rates.length} opsi kurir ditemukan`,
                ),
              ]),
              h(
                "div",
                { class: "rates-cards-grid" },
                rates
                  .filter(
                    (r) =>
                      r.courier_code === "jne" ||
                      r.is_cheapest ||
                      r.is_fastest,
                  )
                  .map((r) => {
                    const isJne = r.courier_code === "jne";
                    return h(
                      "div",
                      {
                        class: `rate-card-item ${isJne ? "rate-card--jne" : ""}`,
                        onclick: (e) => {
                          ratesResultsDiv
                            .querySelectorAll(".rate-card-item")
                            .forEach((el) =>
                              el.classList.remove("is-selected"),
                            );
                          e.currentTarget.classList.add("is-selected");
                          selectedRate = r;
                        },
                      },
                      [
                        h("div", { class: "rate-col-header" }, [
                          h(
                            "strong",
                            {},
                            `${r.courier_name} — ${r.service_name}`,
                          ),
                          r.is_fastest
                            ? h("span", { class: "badge badge--brand" }, "Tercepat")
                            : null,
                          r.is_cheapest
                            ? h("span", { class: "badge badge--success" }, "Termurah")
                            : null,
                        ]),
                        h("div", { class: "rate-col-body" }, [
                          h(
                            "span",
                            { class: "rate-price" },
                            rupiah(r.priceIdr),
                          ),
                          h(
                            "span",
                            { class: "text-muted text-xs font-medium" },
                            [icon("clock"), ` ${r.etd || "-"} hari`],
                          ),
                        ]),
                      ],
                    );
                  }),
              ),
            );
            toast("Tarif ongkir real-time berhasil diperbarui!");
          } catch (err) {
            toast(err.message, "error");
          } finally {
            checkRatesBtn.disabled = false;
            checkRatesBtn.replaceChildren(
              icon("calculator"),
              " Hitung Ulang Tarif",
            );
          }
        },
      },
      [icon("calculator"), " Cek Tarif Real-time"],
    );

    const form = h("form", { class: "shipment-form" }, [
      // Section 1: Data Nasabah & Penerima
      h("div", { class: "shipment-section" }, [
        h("div", { class: "shipment-section__title" }, [
          icon("user"),
          " 1. Data Nasabah & Penerima Emas",
        ]),
        h("div", { class: "field" }, [
          h("label", {}, "Pilih Nasabah Terdaftar"),
          customerSelect,
          manualCustInput,
          custSelectedBanner,
        ]),
        h("div", { class: "form-row-2" }, [
          h("div", { class: "field" }, [
            h("label", {}, "Nama Penerima Emas"),
            recipientNameInput,
          ]),
          h("div", { class: "field" }, [
            h("label", {}, "No. HP Penerima (WhatsApp Alert)"),
            recipientPhoneInput,
          ]),
        ]),
        h("div", { class: "field", style: "margin-bottom: 0;" }, [
          h("label", {}, "Alamat Lengkap Pengiriman"),
          recipientAddressInput,
        ]),
      ]),

      // Section 2: Spesifikasi Paket & Lokasi
      h("div", { class: "shipment-section" }, [
        h("div", { class: "shipment-section__title" }, [
          icon("box"),
          " 2. Lokasi & Spesifikasi Paket Emas",
        ]),
        h("div", { class: "form-row-2" }, [
          h("div", { class: "field" }, [
            h("label", {}, "Kecamatan Asal (Hub Keberangkatan)"),
            originDistrictSelect,
          ]),
          h("div", { class: "field" }, [
            h("label", {}, "Kecamatan Tujuan"),
            destDistrictSelect,
          ]),
        ]),
        h("div", { class: "form-row-2" }, [
          h("div", { class: "field" }, [
            h("label", {}, "Nama Produk Emas"),
            productNameInput,
          ]),
          h("div", { class: "field" }, [
            h("label", {}, "Nilai Deklarasi Asuransi Emas (Rp)"),
            productPriceInput,
          ]),
        ]),
        h("div", { class: "field", style: "margin-bottom: 0;" }, [
          h("label", {}, "Berat Paket (Gram)"),
          weightGramInput,
          weightPresets,
        ]),
      ]),

      // Section 3: Pilihan Layanan Kurir & Ongkir
      h("div", { class: "shipment-section" }, [
        h("div", { class: "flex justify-between items-center mb-2" }, [
          h("div", { class: "shipment-section__title", style: "margin-bottom: 0;" }, [
            icon("truck-fast"),
            " 3. Pilihan Layanan & Ongkir JNE Express",
          ]),
          checkRatesBtn,
        ]),
        ratesResultsDiv,
      ]),
    ]);

    const modal = openModal({
      title: "Buat Pengiriman Emas & Terbitkan Resi Otomatis",
      body: form,
      wide: true,
      actions: [
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost",
            onclick: () => modal.close(),
          },
          "Batal",
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--gold",
            onclick: async (e) => {
              const custId =
                selectedCustomerId ||
                (customerSelect.value === "MANUAL"
                  ? manualCustInput.value.trim()
                  : customerSelect.value.trim());

              if (!custId) {
                toast("Mohon pilih nasabah pemilik emas!", "warning");
                return;
              }
              if (!quoteData?.quoteId || !selectedRate) {
                toast(
                  "Silakan klik 'Cek Tarif Real-time' dan pilih salah satu layanan kurir terlebih dahulu!",
                  "warning",
                );
                return;
              }
              if (
                !recipientNameInput.value.trim() ||
                !recipientPhoneInput.value.trim() ||
                !recipientAddressInput.value.trim()
              ) {
                toast("Mohon lengkapi nama, nomor telepon, dan alamat penerima!", "warning");
                return;
              }

              try {
                e.target.disabled = true;
                e.target.replaceChildren(
                  icon("spinner", { class: "fa-spin" }),
                  " Menerbitkan Resi JNE…",
                );

                const res = await api("/shipments", {
                  method: "POST",
                  idempotent: true,
                  body: {
                    customerId: custId,
                    quoteId: quoteData.quoteId,
                    courierCode: selectedRate.courier_code || "jne",
                    serviceCode: selectedRate.service_code || "CTC23",
                    recipientName: recipientNameInput.value.trim(),
                    recipientPhone: recipientPhoneInput.value.trim(),
                    recipientAddress: recipientAddressInput.value.trim(),
                    originDistrict: originDistrictSelect.value,
                    destDistrict: destDistrictSelect.value,
                    productName: productNameInput.value.trim(),
                    productPrice: Number(productPriceInput.value || 0),
                    weightGram: Number(weightGramInput.value || 1000),
                    shippingCost: selectedRate.priceIdr || 0,
                    etd: selectedRate.etd || "",
                  },
                });

                const createdShipment = res.data;
                toast(
                  `Resi JNE berhasil diterbitkan: ${createdShipment.waybillNumber || createdShipment.shipmentNo}`,
                  "success",
                );
                modal.close();
                await load();
                showTrackingModal(createdShipment);
              } catch (err) {
                toast(err.message, "error");
              } finally {
                e.target.disabled = false;
                e.target.replaceChildren(
                  icon("paper-plane"),
                  " Kirim & Terbitkan Resi JNE",
                );
              }
            },
          },
          [icon("paper-plane"), " Kirim & Terbitkan Resi JNE"],
        ),
      ],
    });
  }

  function openDirectTrackModal() {
    const waybillInput = h("input", {
      class: "input",
      placeholder: "Masukkan Nomor Resi JNE / AWB (misal: JNE0192837465012)",
      required: true,
      style: "font-size: 15px; font-weight: 600;",
    });

    const form = h("form", { class: "field" }, [
      h("label", {}, "Nomor Resi / AWB JNE"),
      waybillInput,
      h(
        "span",
        { class: "text-muted text-xs mt-1" },
        "Dapat melacak paket emas yang dikirim melalui sistem CRM maupun resi JNE lainnya.",
      ),
    ]);

    const modal = openModal({
      title: "Lacak Cepat Nomor Resi JNE",
      body: form,
      actions: [
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost",
            onclick: () => modal.close(),
          },
          "Batal",
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--primary",
            onclick: async (e) => {
              const wb = waybillInput.value.trim();
              if (!wb) {
                toast("Mohon masukkan nomor resi!", "warning");
                return;
              }
              try {
                e.target.disabled = true;
                const res = await api(
                  `/shipments/track/${encodeURIComponent(wb)}`,
                );
                modal.close();
                showTrackingModal(res.data);
              } catch (err) {
                toast(err.message, "error");
              } finally {
                e.target.disabled = false;
              }
            },
          },
          [icon("search"), " Lacak Resi"],
        ),
      ],
    });
  }

  async function load() {
    results.replaceChildren(
      h("div", { class: "empty" }, "Memuat data pengiriman…"),
    );

    try {
      // Load stats & balance & shipments in parallel
      const [statsRes, balanceRes, shipmentsRes] = await Promise.all([
        api("/shipments/stats", {
          query: { branchId: branchSelect?.value || undefined },
        }),
        api("/shipments/balance"),
        api("/shipments", {
          query: {
            status: statusSelect.value || undefined,
            search: searchInput.value || undefined,
            branchId: branchSelect?.value || undefined,
            pageSize: 50,
          },
        }),
      ]);

      const stats = statsRes?.data || {};
      const balanceData = balanceRes?.data || {};

      // Render 5 Standard KPI Cards
      statsContainer.replaceChildren(
        kpiCard("truck-fast", "Total Pengiriman Emas", String(stats.total || 0)),
        kpiCard(
          "box",
          "Menyiapkan / Resi Baru",
          String((stats.preparing || 0) + (stats.dispatched || 0)),
        ),
        kpiCard("road", "Dalam Perjalanan", String(stats.inTransit || 0)),
        kpiCard("circle-check", "Terkirim Sukses", String(stats.delivered || 0)),
        kpiCard("wallet", "Saldo Ekspedisi API", rupiah(balanceData.balance || 0)),
      );

      // Render shipments table or clean empty state
      const shipments = shipmentsRes?.data?.data || [];
      if (!shipments.length) {
        results.replaceChildren(
          h("div", { class: "shipments-empty" }, [
            h("div", { class: "shipments-empty__icon" }, icon("truck-fast")),
            h("h3", { class: "shipments-empty__title" }, "Belum Ada Pengiriman Emas"),
            h(
              "p",
              { class: "shipments-empty__desc" },
              "Tidak ada paket pengiriman emas yang sesuai dengan filter yang dipilih. Anda dapat membuat pengiriman baru atau melacak nomor resi.",
            ),
            can("shipment:write")
              ? h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn--gold mt-2",
                    onclick: openCreateShipmentModal,
                  },
                  [icon("plus"), " Buat Pengiriman Emas & Resi Baru"],
                )
              : null,
          ]),
        );
        return;
      }

      const columns = [
        {
          label: "No. Resi & Pengiriman",
          render: (s) =>
            h("div", { class: "waybill-cell" }, [
              s.waybillNumber
                ? h("div", { class: "flex items-center gap-1" }, [
                    h(
                      "strong",
                      {
                        class: "font-mono text-sm",
                        style: "color: var(--heading); letter-spacing: 0.02em;",
                      },
                      s.waybillNumber,
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        class: "btn-copy-icon",
                        title: "Salin Nomor Resi (AWB)",
                        onclick: (e) => {
                          e.stopPropagation();
                          navigator.clipboard.writeText(s.waybillNumber);
                          toast("Nomor resi disalin!");
                        },
                      },
                      icon("copy"),
                    ),
                  ])
                : h("span", { class: "badge badge--warning text-xs" }, "Pending AWB"),
              h("div", { class: "text-muted text-xs" }, [
                dateTime(s.createdAt),
                h("span", { style: "opacity: 0.4; margin: 0 5px;" }, "•"),
                h("span", { class: "font-mono" }, s.shipmentNo),
              ]),
            ]),
        },
        {
          label: "Penerima & Paket Emas",
          render: (s) =>
            h("div", { class: "recipient-cell" }, [
              h("strong", { style: "color: var(--heading);" }, s.recipientName),
              h(
                "div",
                {
                  class: "text-xs font-medium",
                  style: "color: var(--gold-200); margin: 1px 0;",
                },
                s.productName,
              ),
              h("div", { class: "text-muted text-xs" }, [
                s.recipientPhone,
                ` • ${rupiah(s.productPrice)} (${s.weightGram}g)`,
              ]),
            ]),
        },
        {
          label: "Kurir",
          render: (s) => {
            const courier = (s.courierCode || "JNE").toUpperCase();
            const isJne = courier.includes("JNE");
            const isSicepat = courier.includes("SICEPAT");
            const pillClass = isJne
              ? "courier-pill--jne"
              : isSicepat
                ? "courier-pill--sicepat"
                : "courier-pill--default";
            return h("div", { class: "courier-badge-box" }, [
              h("span", { class: `courier-pill ${pillClass}` }, courier),
              h("div", { class: "courier-meta" }, [
                h(
                  "span",
                  { class: "courier-service-code" },
                  s.serviceCode || "REG",
                ),
              ]),
            ]);
          },
        },
        {
          label: "Status Pengiriman",
          render: (s) => {
            const meta = STATUS_META[s.status] || {
              label: s.status,
              tone: "neutral",
              dot: "#9ca3af",
            };
            return h("div", { class: "shipment-status-cell" }, [
              h("span", { class: `status-pill status-pill--${meta.tone}` }, [
                h("span", {
                  class: "status-pill__dot",
                  style: `background-color: ${meta.dot};`,
                }),
                meta.label,
              ]),
              s.latestCheckpoint
                ? h(
                    "div",
                    {
                      class: "shipment-row-tracking",
                      title: s.latestCheckpoint,
                    },
                    s.latestCheckpoint,
                  )
                : null,
            ]);
          },
        },
        {
          label: "Ongkir",
          align: "right",
          render: (s) =>
            h("div", { style: "text-align: right;" }, [
              h(
                "strong",
                {
                  class: "font-mono text-sm",
                  style: "color: var(--heading);",
                },
                rupiah(s.shippingCost || 0),
              ),
              s.etd
                ? h(
                    "div",
                    { class: "text-muted text-xs" },
                    `ETD ${s.etd}${String(s.etd).toLowerCase().includes("hari") || String(s.etd).toLowerCase().includes("hr") ? "" : " hr"}`,
                  )
                : null,
            ]),
        },
        {
          label: "Aksi",
          align: "right",
          render: (s) =>
            h("div", { class: "flex gap-1 justify-end", style: "justify-content: flex-end;" }, [
              h(
                "button",
                {
                  type: "button",
                  class: "btn btn--compact btn--ghost",
                  title: "Lacak Live Checkpoint",
                  onclick: (e) => {
                    e.stopPropagation();
                    showTrackingModal(s);
                  },
                },
                [icon("location-dot"), " Lacak"],
              ),
              can("shipment:write")
                ? h(
                    "button",
                    {
                      type: "button",
                      class: "btn btn--compact btn--ghost",
                      title: "Sinkronkan Status Ekspedisi",
                      onclick: (e) => {
                        e.stopPropagation();
                        syncTracking(s);
                      },
                    },
                    icon("rotate"),
                  )
                : null,
            ]),
        },
      ];

      const tElement = table(columns, shipments, {
        onRowClick: (s) => showTrackingModal(s),
      });
      results.replaceChildren(tElement);
    } catch (err) {
      results.replaceChildren(
        h(
          "div",
          { class: "empty text-danger" },
          `Gagal memuat pengiriman: ${err.message}`,
        ),
      );
    }
  }

  statusSelect.addEventListener("change", load);
  searchInput.addEventListener("input", () => {
    clearTimeout(searchInput._timer);
    searchInput._timer = setTimeout(load, 300);
  });
  if (branchSelect) branchSelect.addEventListener("change", load);

  const toolbar = h("div", { class: "card shipments-toolbar" }, [
    h(
      "div",
      { class: "shipments-toolbar__filters" },
      [statusSelect, searchInput, branchSelect].filter(Boolean),
    ),
    h(
      "div",
      { class: "shipments-toolbar__actions" },
      [
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost",
            onclick: openDirectTrackModal,
          },
          [icon("search"), " Lacak Resi Cepat"],
        ),
        can("shipment:write")
          ? h(
              "button",
              {
                type: "button",
                class: "btn btn--gold",
                onclick: openCreateShipmentModal,
              },
              [icon("plus"), " Buat Pengiriman Emas & Resi"],
            )
          : null,
      ].filter(Boolean),
    ),
  ]);

  view.replaceChildren(
    h("div", { class: "view-header" }, [
      h("h1", { class: "view-header__title" }, "Logistik & Resi Ekspedisi"),
      h(
        "p",
        { class: "view-header__subtitle" },
        "Manajemen Pengiriman Emas & Pelacakan Resi Real-time (Gateway api.co.id)",
      ),
    ]),
    statsContainer,
    toolbar,
    results,
  );

  await load();
}
