/**
 * Direktori & Alamat Cabang RajaEmas.id
 * Menampilkan 131+ gerai resmi hasil sinkronisasi dari API REI
 * dengan alamat presisi, jam operasional, kontak WhatsApp, dan peta Google Maps.
 */
import { api } from "../api.js";
import { h, icon, openModal, toast } from "../dom.js";

function cleanPhoneForWa(phone) {
  if (!phone) return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  return digits;
}

function timezoneBadgeClass(tz) {
  if (tz === "Asia/Jayapura") return "badge badge--purple";
  if (tz === "Asia/Makassar") return "badge badge--warning";
  return "badge badge--info";
}

function timezoneShort(tz) {
  if (tz === "Asia/Jayapura") return "WIT";
  if (tz === "Asia/Makassar") return "WITA";
  return "WIB";
}

function openBranchDetailModal(b) {
  const waNumber = cleanPhoneForWa(b.phone);

  const body = h(
    "div",
    { class: "branch-modal" },
    // Header Info
    h(
      "div",
      { class: "branch-modal__head" },
      h(
        "div",
        { class: "branch-modal__badges" },
        h(
          "span",
          { class: "badge badge--gold" },
          b.code || `REI-${b.branchNumber}`,
        ),
        h(
          "span",
          { class: timezoneBadgeClass(b.timezone) },
          timezoneShort(b.timezone),
        ),
        b.notes ? h("span", { class: "badge badge--success" }, b.notes) : null,
      ),
      h("h3", { class: "branch-modal__title" }, b.name),
    ),

    // Grid Info
    h(
      "div",
      { class: "branch-modal__grid" },
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Kota & Provinsi"),
        h(
          "span",
          { class: "branch-modal__val" },
          `${b.city ?? "-"}, ${b.province ?? "-"}`,
        ),
      ),
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Kecamatan / Distrik"),
        h("span", { class: "branch-modal__val" }, b.district || "-"),
      ),
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Jam Operasional"),
        h(
          "span",
          { class: "branch-modal__val" },
          icon("clock"),
          b.operationalHours || "10.00 - 20.00 WIB",
        ),
      ),
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Kontak / WhatsApp"),
        h(
          "span",
          { class: "branch-modal__val" },
          icon("phone"),
          b.phone ? b.phone : "Belum tersedia",
        ),
      ),
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Koordinat GPS"),
        h(
          "span",
          { class: "branch-modal__val branch-modal__coords" },
          b.latitude && b.longitude
            ? `${b.latitude}, ${b.longitude}`
            : "Belum diset",
        ),
      ),
      h(
        "div",
        { class: "branch-modal__item" },
        h("span", { class: "branch-modal__label" }, "Sinkronisasi Terakhir"),
        h(
          "span",
          { class: "branch-modal__val" },
          b.syncedAt
            ? new Date(b.syncedAt).toLocaleString("id-ID", {
                dateStyle: "medium",
                timeStyle: "short",
              })
            : "Database Internal",
        ),
      ),
    ),

    // Full Address Card
    h(
      "div",
      { class: "branch-modal__address-card" },
      h("div", { class: "branch-modal__label" }, "Alamat Lengkap"),
      h(
        "p",
        { class: "branch-modal__address-text" },
        b.address || "Alamat gerai belum diisi.",
      ),
    ),

    // Interactive Google Maps Embed
    h(
      "div",
      { class: "branch-modal__map-wrapper" },
      h("iframe", {
        src:
          b.mapEmbedUrl ||
          (b.latitude && b.longitude
            ? `https://maps.google.com/maps?q=${b.latitude},${b.longitude}&t=m&z=15&output=embed&iwloc=near`
            : `https://maps.google.com/maps?q=${encodeURIComponent("Raja Emas " + (b.name || "") + " " + (b.city || ""))}&t=m&z=15&output=embed&iwloc=near`),
        class: "branch-modal__iframe",
        loading: "lazy",
        referrerpolicy: "no-referrer-when-downgrade",
        title: `Peta Lokasi ${b.name}`,
        allowfullscreen: true,
      }),
    ),
  );

  const actions = [];

  if (waNumber) {
    actions.push(
      h(
        "a",
        {
          href: `https://wa.me/${waNumber}?text=Halo%20RajaEmas%20${encodeURIComponent(b.name)}`,
          target: "_blank",
          rel: "noopener noreferrer",
          class: "btn btn--sm btn--success",
        },
        icon("phone"),
        "Chat WhatsApp",
      ),
    );
  }

  const mapsHref =
    b.mapLink ||
    (b.latitude && b.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Raja Emas " + (b.name || ""))}`);

  actions.push(
    h(
      "a",
      {
        href: mapsHref,
        target: "_blank",
        rel: "noopener noreferrer",
        class: "btn btn--sm btn--primary",
      },
      icon("location-dot"),
      "Buka Google Maps",
    ),
  );

  const { dialog, close } = openModal({
    title: `Detail Cabang · ${b.code || b.name}`,
    body,
    wide: true,
    actions: [
      ...actions,
      h(
        "button",
        {
          type: "button",
          class: "btn btn--ghost btn--sm",
          onclick: () => close(),
        },
        "Tutup",
      ),
    ],
  });

  return dialog;
}

export async function renderBranches(view, { can }) {
  view.replaceChildren(
    h(
      "div",
      { class: "loading-placeholder" },
      icon("sync"),
      "Memuat direktori cabang...",
    ),
  );

  let branches = [];
  try {
    const { data } = await api("/branches/directory");
    branches = data || [];
  } catch (err) {
    view.replaceChildren(
      h(
        "div",
        { class: "alert alert--danger" },
        "Gagal memuat direktori cabang: ",
        err.message,
      ),
    );
    return;
  }

  // State filtering
  let searchQuery = "";
  let selectedProvince = "";
  let selectedTz = "";

  // Unique Provinces
  const provinces = [
    ...new Set(branches.map((b) => b.province).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  // Container elements
  const countBadge = h(
    "span",
    { class: "badge badge--gold" },
    `${branches.length} Gerai`,
  );
  const cardsGrid = h("div", { class: "branch-grid" });

  function applyFilter() {
    const q = searchQuery.toLowerCase().trim();
    const filtered = branches.filter((b) => {
      if (selectedProvince && b.province !== selectedProvince) return false;
      if (selectedTz) {
        const short = timezoneShort(b.timezone);
        if (short !== selectedTz) return false;
      }
      if (q) {
        const matchName = (b.name || "").toLowerCase().includes(q);
        const matchCode = (b.code || "").toLowerCase().includes(q);
        const matchAddress = (b.address || "").toLowerCase().includes(q);
        const matchCity = (b.city || "").toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchAddress && !matchCity)
          return false;
      }
      return true;
    });

    countBadge.textContent = `${filtered.length} Gerai`;

    if (filtered.length === 0) {
      cardsGrid.replaceChildren(
        h(
          "div",
          { class: "branch-empty" },
          icon("store"),
          h("h4", {}, "Tidak ada cabang yang cocok"),
          h(
            "p",
            { class: "muted" },
            "Coba ubah kata kunci pencarian atau reset filter wilayah.",
          ),
        ),
      );
      return;
    }

    cardsGrid.replaceChildren(
      ...filtered.map((b) => {
        const waNumber = cleanPhoneForWa(b.phone);

        return h(
          "div",
          { class: "branch-card" },
          // Header Card
          h(
            "div",
            { class: "branch-card__head" },
            h(
              "div",
              { class: "branch-card__pills" },
              h(
                "span",
                { class: "badge badge--gold" },
                b.code || `REI-${b.branchNumber}`,
              ),
              h(
                "span",
                { class: timezoneBadgeClass(b.timezone) },
                timezoneShort(b.timezone),
              ),
            ),
            b.notes
              ? h("span", { class: "branch-card__status-tag" }, b.notes)
              : null,
          ),

          // Title
          h("h3", { class: "branch-card__title" }, b.name),

          // Address
          h(
            "p",
            { class: "branch-card__address" },
            icon("location-dot"),
            b.address || "Alamat gerai belum tercatat.",
          ),

          // Meta Info
          h(
            "div",
            { class: "branch-card__meta" },
            h(
              "div",
              { class: "branch-card__meta-item" },
              icon("map-pin"),
              `${b.city || "-"}, ${b.province || "-"}`,
            ),
            h(
              "div",
              { class: "branch-card__meta-item" },
              icon("clock"),
              b.operationalHours || "10.00 - 20.00 WIB",
            ),
            b.phone
              ? h(
                  "div",
                  { class: "branch-card__meta-item" },
                  icon("phone"),
                  b.phone,
                )
              : null,
          ),

          // Actions
          h(
            "div",
            { class: "branch-card__actions" },
            h(
              "button",
              {
                type: "button",
                class: "btn btn--ghost btn--sm",
                onclick: () => openBranchDetailModal(b),
              },
              icon("circle-info"),
              "Detail & Peta",
            ),
            b.mapLink
              ? h(
                  "a",
                  {
                    href: b.mapLink,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    class: "btn btn--ghost btn--sm",
                    title: "Buka Lokasi di Google Maps",
                  },
                  icon("location-dot"),
                  "Maps",
                )
              : null,
            waNumber
              ? h(
                  "a",
                  {
                    href: `https://wa.me/${waNumber}?text=Halo%20RajaEmas%20${encodeURIComponent(b.name)}`,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    class: "btn btn--primary btn--sm branch-card__wa-btn",
                    title: "Chat WhatsApp Gerai",
                  },
                  icon("phone"),
                  "Chat WA",
                )
              : null,
          ),
        );
      }),
    );
  }

  // Header & Controls
  const searchInput = h("input", {
    type: "search",
    class: "input branch-search__input",
    placeholder: "Cari nama cabang, jalan, atau kota...",
    oninput: (e) => {
      searchQuery = e.target.value;
      applyFilter();
    },
  });

  const provinceSelect = h(
    "select",
    {
      class: "input branch-filter__select",
      onchange: (e) => {
        selectedProvince = e.target.value;
        applyFilter();
      },
    },
    h("option", { value: "" }, "Semua Provinsi"),
    provinces.map((prov) => h("option", { value: prov }, prov)),
  );

  const tzSelect = h(
    "select",
    {
      class: "input branch-filter__select",
      onchange: (e) => {
        selectedTz = e.target.value;
        applyFilter();
      },
    },
    h("option", { value: "" }, "Semua Zona Waktu"),
    h("option", { value: "WIB" }, "WIB (Waktu Indonesia Barat)"),
    h("option", { value: "WITA" }, "WITA (Waktu Indonesia Tengah)"),
    h("option", { value: "WIT" }, "WIT (Waktu Indonesia Timur)"),
  );

  // Sync button (for HQ Staff)
  const canSync = can("integration:manage");
  let syncBtn = null;
  if (canSync) {
    syncBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn--primary btn--sm",
        onclick: async () => {
          syncBtn.disabled = true;
          syncBtn.textContent = "Menyinkronkan...";
          try {
            const { data } = await api("/branches/sync", { method: "POST" });
            toast(
              `✔ Berhasil menyinkronkan ${data.totalFetched} cabang (${data.updated} diperbarui, ${data.inserted} baru)`,
            );
            // Refresh
            const res = await api("/branches/directory");
            branches = res.data || [];
            applyFilter();
          } catch (err) {
            toast(`✖ Gagal sinkronisasi: ${err.message}`, "error");
          } finally {
            syncBtn.disabled = false;
            syncBtn.replaceChildren(icon("sync"), "Sinkronkan Ulang API REI");
          }
        },
      },
      icon("sync"),
      "Sinkronkan Ulang API REI",
    );
  }

  // Distribution Metrics
  const wibCount = branches.filter((b) => b.timezone === "Asia/Jakarta").length;
  const witaCount = branches.filter(
    (b) => b.timezone === "Asia/Makassar",
  ).length;
  const witCount = branches.filter(
    (b) => b.timezone === "Asia/Jayapura",
  ).length;

  const statBar = h(
    "div",
    { class: "branch-stats" },
    h(
      "div",
      { class: "branch-stat-item" },
      h("span", { class: "branch-stat-item__label" }, "Total Gerai"),
      h("strong", { class: "branch-stat-item__num" }, String(branches.length)),
    ),
    h(
      "div",
      { class: "branch-stat-item" },
      h("span", { class: "branch-stat-item__label" }, "Zona WIB"),
      h(
        "strong",
        { class: "branch-stat-item__num branch-stat-item__num--wib" },
        String(wibCount),
      ),
    ),
    h(
      "div",
      { class: "branch-stat-item" },
      h("span", { class: "branch-stat-item__label" }, "Zona WITA"),
      h(
        "strong",
        { class: "branch-stat-item__num branch-stat-item__num--wita" },
        String(witaCount),
      ),
    ),
    h(
      "div",
      { class: "branch-stat-item" },
      h("span", { class: "branch-stat-item__label" }, "Zona WIT"),
      h(
        "strong",
        { class: "branch-stat-item__num branch-stat-item__num--wit" },
        String(witCount),
      ),
    ),
  );

  // Initial apply
  applyFilter();

  view.replaceChildren(
    // Page Header
    h(
      "div",
      { class: "page-header" },
      h(
        "div",
        {},
        h(
          "div",
          { class: "page-header__title-row" },
          h("h1", { class: "page-title" }, "Alamat Cabang RajaEmas.id"),
          countBadge,
        ),
        h(
          "p",
          { class: "page-subtitle" },
          "Direktori seluruh gerai cabang resmi Raja Emas Indonesia (REI) di seluruh Nusantara.",
        ),
      ),
      syncBtn ? h("div", { class: "page-header__actions" }, syncBtn) : null,
    ),

    // Stats
    statBar,

    // Filter Toolbar
    h(
      "div",
      { class: "branch-toolbar" },
      h(
        "div",
        { class: "branch-toolbar__search" },
        icon("search"),
        searchInput,
      ),
      h("div", { class: "branch-toolbar__filters" }, provinceSelect, tzSelect),
    ),

    // Cards Grid
    cardsGrid,
  );
}
