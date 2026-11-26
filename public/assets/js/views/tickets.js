import { api } from "../api.js";
import { formDialog, h, icon, openModal, table, toast } from "../dom.js";
import { badge, dateTime, LABELS } from "../format.js";

const STATUS_OPTIONS = [
  ["", "Semua Status"],
  ["OPEN", "Open"],
  ["IN_PROGRESS", "In Progress"],
  ["ESCALATED", "Escalated"],
  ["RESOLVED", "Resolved"],
  ["CLOSED", "Closed"],
];

const CATEGORY_OPTIONS = [
  ["", "Semua Kategori"],
  ["TRANSACTION", "Transaksi"],
  ["APPRAISAL", "Penaksiran"],
  ["SERVICE", "Layanan"],
  ["GENERAL", "Umum"],
];

const NEXT_ACTIONS = {
  OPEN: [
    ["IN_PROGRESS", "Mulai Kerjakan", "play", "btn--primary"],
    ["ESCALATED", "Eskalasi", "triangle-exclamation", "btn--ghost"],
    ["RESOLVED", "Selesaikan", "check", "btn--gold"],
  ],
  IN_PROGRESS: [
    ["ESCALATED", "Eskalasi", "triangle-exclamation", "btn--ghost"],
    ["RESOLVED", "Selesaikan", "check", "btn--gold"],
  ],
  ESCALATED: [
    ["IN_PROGRESS", "Ambil Alih", "play", "btn--primary"],
    ["RESOLVED", "Selesaikan", "check", "btn--gold"],
  ],
  RESOLVED: [
    ["IN_PROGRESS", "Buka Kembali", "rotate-left", "btn--ghost"],
    ["CLOSED", "Tutup Tiket", "lock", "btn--ghost"],
  ],
  CLOSED: [["IN_PROGRESS", "Buka Kembali", "rotate-left", "btn--ghost"]],
};

export async function renderTickets(view, { user, branches, can }) {
  const results = h("div", { class: "card" });
  const statusSelect = h(
    "select",
    { class: "select select--compact", "aria-label": "Filter status" },
    STATUS_OPTIONS.map(([val, label]) => h("option", { value: val }, label)),
  );
  const categorySelect = h(
    "select",
    { class: "select select--compact", "aria-label": "Filter kategori" },
    CATEGORY_OPTIONS.map(([val, label]) => h("option", { value: val }, label)),
  );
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

  async function updateTicketStatus(ticket, status, onUpdated) {
    try {
      await api(`/tickets/${ticket.id}/status`, {
        method: "PATCH",
        idempotent: true,
        body: { status },
      });
      toast(`Tiket ${ticket.ticketNo}: ${LABELS.ticketStatus[status][0]}`);
      await load();
      if (onUpdated) onUpdated();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function openTicketDetail(ticket) {
    try {
      const { data } = await api(`/tickets/${ticket.id}`);
      const t = data;

      const isBreached =
        ["OPEN", "IN_PROGRESS"].includes(t.status) &&
        new Date(t.slaDueAt) < new Date();

      // Info metadata card (4 columns on desktop, 2 on tablet, 1 on mobile)
      const metaCard = h(
        "div",
        { class: "ticket-meta-card" },
        [
          [
            "Nasabah",
            h(
              "a",
              {
                href: `#/customers/${t.customerId}`,
                class: "ticket-meta-link",
              },
              icon("user"),
              t.customerName,
            ),
          ],
          [
            "Cabang",
            h(
              "span",
              {
                class: "ticket-meta-val",
                title: t.branchCode
                  ? `${t.branchCode} — ${t.branchName ?? ""}`
                  : "Kantor Pusat / Umum",
              },
              icon("building"),
              t.branchCode
                ? `${t.branchCode} · ${t.branchName ?? ""}`
                : "Pusat / Umum",
            ),
          ],
          [
            "Kategori",
            h("span", { class: "ticket-meta-val" }, icon("tag"), t.category),
          ],
          ["Prioritas", badge("ticketPriority", t.priority)],
          ["Status", badge("ticketStatus", t.status)],
          [
            "Target SLA",
            h(
              "span",
              { class: "ticket-meta-val" },
              icon("clock"),
              dateTime(t.slaDueAt),
              isBreached
                ? h("span", { class: "badge badge--danger" }, "Overdue")
                : null,
            ),
          ],
          [
            "Dibuat",
            h("span", { class: "ticket-meta-val" }, dateTime(t.createdAt)),
          ],
          [
            "Petugas",
            h(
              "span",
              { class: "ticket-meta-val" },
              icon("user-check"),
              t.assignedToName ??
                h("span", { class: "muted" }, "Belum Ditugaskan"),
            ),
          ],
        ].map(([label, value]) =>
          h(
            "div",
            { class: "ticket-meta-item" },
            h("span", { class: "ticket-meta-item__label" }, label),
            h("span", { class: "ticket-meta-item__value" }, value),
          ),
        ),
      );

      // Subject & Description Card
      const subjectCard = h(
        "div",
        { class: "ticket-subject-card" },
        h("div", { class: "ticket-subject-card__label" }, "Subjek Keluhan"),
        h("h3", { class: "ticket-subject-card__title" }, t.subject),
        t.description
          ? h("div", { class: "ticket-subject-card__desc" }, t.description)
          : null,
      );

      // Section Header for Activity
      const sectionHeader = h(
        "div",
        { class: "ticket-section-header" },
        h(
          "h3",
          { class: "ticket-section-title" },
          icon("comments"),
          "Riwayat Aktivitas & Pesan",
        ),
        h(
          "span",
          { class: "ticket-section-count" },
          `${t.messages.length} Aktivitas`,
        ),
      );

      // Thread Messages List
      const messagesList = h(
        "div",
        { class: "ticket-thread" },
        t.messages.length === 0
          ? h(
              "div",
              { class: "ticket-empty-thread" },
              icon("comments"),
              "Belum ada riwayat aktivitas atau pesan lanjutan.",
            )
          : t.messages.map((m) =>
              h(
                "div",
                {
                  class: `ticket-msg${m.isInternal ? " ticket-msg--internal" : ""}${m.senderType === "SYSTEM" ? " ticket-msg--system" : ""}`,
                },
                h(
                  "div",
                  { class: "ticket-msg__head" },
                  h(
                    "div",
                    { class: "ticket-msg__author" },
                    icon(
                      m.senderType === "SYSTEM"
                        ? "robot"
                        : m.isInternal
                          ? "user-shield"
                          : "user",
                    ),
                    m.senderName,
                    m.isInternal
                      ? h(
                          "span",
                          { class: "badge badge--warning" },
                          "Internal Note",
                        )
                      : null,
                    m.senderType === "SYSTEM"
                      ? h(
                          "span",
                          { class: "badge badge--danger" },
                          "System Alert",
                        )
                      : null,
                  ),
                  h(
                    "span",
                    { class: "ticket-msg__time" },
                    icon("clock"),
                    dateTime(m.createdAt),
                  ),
                ),
                h("div", { class: "ticket-msg__body" }, m.message),
              ),
            ),
      );

      // Reply Box
      const msgInput = h("textarea", {
        class: "input ticket-reply-box__input",
        rows: 3,
        placeholder:
          "Tulis balasan nasabah atau catatan internal penanganan tiket...",
      });
      const internalCheck = h("input", {
        type: "checkbox",
        id: "is-internal-check",
      });
      const internalLabel = h(
        "label",
        {
          for: "is-internal-check",
          class: "ticket-reply-check",
        },
        internalCheck,
        "Catatan internal (hanya staf, tidak terlihat oleh nasabah)",
      );

      const sendBtn = h(
        "button",
        {
          class: "btn btn--primary btn--sm",
          onclick: async () => {
            const text = msgInput.value.trim();
            if (!text) return;
            sendBtn.disabled = true;
            try {
              await api(`/tickets/${t.id}/messages`, {
                method: "POST",
                body: { message: text, isInternal: internalCheck.checked },
              });
              toast("Pesan berhasil ditambahkan");
              modal.close();
              await openTicketDetail(t);
            } catch (err) {
              toast(err.message, "error");
            } finally {
              sendBtn.disabled = false;
            }
          },
        },
        icon("paper-plane"),
        "Kirim Pesan",
      );

      const replyCard = can("ticket:write")
        ? h(
            "div",
            { class: "ticket-reply-box" },
            h(
              "div",
              { class: "ticket-reply-box__title" },
              icon("pen-to-square"),
              "Tambah Respon / Catatan Internal",
            ),
            msgInput,
            h(
              "div",
              { class: "ticket-reply-box__actions" },
              internalLabel,
              sendBtn,
            ),
          )
        : null;

      const body = h(
        "div",
        { class: "ticket-detail" },
        metaCard,
        subjectCard,
        sectionHeader,
        messagesList,
        replyCard,
      );

      // Quick status transition action buttons
      const statusActions = (NEXT_ACTIONS[t.status] ?? []).map(
        ([nextStatus, label, iconName, btnClass]) =>
          h(
            "button",
            {
              class: `btn ${btnClass ?? "btn--ghost"} btn--sm`,
              onclick: () =>
                updateTicketStatus(t, nextStatus, () => {
                  modal.close();
                  openTicketDetail(t);
                }),
            },
            icon(iconName),
            label,
          ),
      );

      const modal = openModal({
        title: `Tiket ${t.ticketNo}`,
        wide: true,
        body,
        actions: [
          ...statusActions,
          h(
            "button",
            { class: "btn btn--ghost btn--sm", onclick: () => modal.close() },
            "Tutup",
          ),
        ],
      });
    } catch (err) {
      toast(err.message, "error");
    }
  }

  const columns = [
    {
      label: "Nomor Tiket",
      render: (t) =>
        h(
          "a",
          {
            href: "#/tickets",
            class: "ticket-meta-link",
            onclick: (e) => {
              e.preventDefault();
              openTicketDetail(t);
            },
          },
          icon("ticket"),
          t.ticketNo,
        ),
    },
    {
      label: "Nasabah",
      render: (t) =>
        h(
          "a",
          {
            href: `#/customers/${t.customerId}`,
            class: "ticket-meta-link",
          },
          t.customerName,
        ),
    },
    {
      label: "Cabang",
      render: (t) => t.branchCode ?? "Pusat / Umum",
    },
    { label: "Kategori", render: (t) => t.category },
    {
      label: "Subjek",
      render: (t) =>
        h(
          "span",
          { title: t.subject, class: "ticket-meta-val" },
          t.subject.length > 35 ? t.subject.slice(0, 35) + "…" : t.subject,
        ),
    },
    { label: "Prioritas", render: (t) => badge("ticketPriority", t.priority) },
    { label: "Status", render: (t) => badge("ticketStatus", t.status) },
    {
      label: "Batas SLA",
      render: (t) => {
        const isBreached =
          ["OPEN", "IN_PROGRESS"].includes(t.status) &&
          new Date(t.slaDueAt) < new Date();
        return h(
          "span",
          {
            class: isBreached ? "badge badge--danger" : "muted",
          },
          isBreached
            ? `Terlewat (${dateTime(t.slaDueAt)})`
            : dateTime(t.slaDueAt),
        );
      },
    },
    {
      label: "Aksi",
      render: (t) =>
        h(
          "div",
          { class: "btn-group" },
          h(
            "button",
            {
              class: "btn btn--ghost btn--sm",
              title: "Lihat Rincian & Kronologi Pesan",
              onclick: () => openTicketDetail(t),
            },
            icon("eye"),
            "Rincian",
          ),
          can("ticket:write") &&
            (NEXT_ACTIONS[t.status] ?? []).map(([status, label, iconName]) =>
              h(
                "button",
                {
                  class: "btn btn--ghost btn--sm",
                  title: label,
                  onclick: () => updateTicketStatus(t, status),
                },
                icon(iconName),
              ),
            ),
        ),
    },
  ];

  async function load() {
    try {
      const { data } = await api("/tickets", {
        query: {
          status: statusSelect.value || undefined,
          category: categorySelect.value || undefined,
          branchId: branchSelect?.value || undefined,
        },
      });
      results.replaceChildren(
        table(columns, data, { emptyText: "Belum ada tiket layanan" }),
      );
    } catch (error) {
      toast(error.message, "error");
    }
  }

  statusSelect.addEventListener("change", load);
  categorySelect.addEventListener("change", load);
  branchSelect?.addEventListener("change", load);

  const slaCheckBtn = h(
    "button",
    {
      class: "btn btn--ghost",
      title: "Jalankan evaluasi kepatuhan SLA secara otomatis",
      onclick: async () => {
        slaCheckBtn.disabled = true;
        try {
          const res = await api("/tickets/sla-check", { method: "POST" });
          toast(
            `Evaluasi SLA selesai: ${res.data.escalatedCount} tiket dieskalasi otomatis`,
          );
          await load();
        } catch (err) {
          toast(err.message, "error");
        } finally {
          slaCheckBtn.disabled = false;
        }
      },
    },
    icon("clock-rotate-left"),
    "Periksa SLA",
  );

  const newTicketBtn = can("ticket:write")
    ? h(
        "button",
        {
          class: "btn btn--primary",
          onclick: () =>
            openCreateTicketDialog({ branches, user, onSuccess: load }),
        },
        icon("plus"),
        "Tiket Baru",
      )
    : null;

  view.replaceChildren(
    h(
      "div",
      { class: "toolbar" },
      h("h1", {}, "Tiket Layanan & SLA"),
      statusSelect,
      categorySelect,
      branchSelect,
      h("span", { class: "spacer" }),
      slaCheckBtn,
      newTicketBtn,
    ),
    results,
  );

  await load();
}

export async function openCreateTicketDialog({
  customerId,
  branches,
  user,
  onSuccess,
}) {
  const fields = [];

  if (!customerId) {
    fields.push({
      name: "customerId",
      label: "ID Nasabah (UUID)",
      type: "text",
      required: true,
      placeholder: "contoh: 98f2f621-581f-48f2-9172-215838de1cd4",
    });
  }

  if (!user.branchId) {
    fields.push({
      name: "branchId",
      label: "Cabang Penanganan",
      type: "select",
      options: [
        { value: "", label: "Kantor Pusat / Umum" },
        ...branches.map((b) => ({
          value: b.id,
          label: `${b.code} — ${b.name}`,
        })),
      ],
    });
  }

  fields.push(
    {
      name: "category",
      label: "Kategori Keluhan / Permintaan",
      type: "select",
      required: true,
      options: [
        { value: "TRANSACTION", label: "Transaksi & Pembayaran" },
        { value: "APPRAISAL", label: "Penaksiran & Buyback" },
        { value: "SERVICE", label: "Pelayanan Cabang" },
        { value: "GENERAL", label: "Informasi Umum" },
      ],
    },
    {
      name: "priority",
      label: "Prioritas & SLA Target",
      type: "select",
      value: "MEDIUM",
      options: [
        { value: "LOW", label: "Rendah (Target SLA 48 Jam)" },
        { value: "MEDIUM", label: "Sedang (Target SLA 24 Jam)" },
        { value: "HIGH", label: "Tinggi (Target SLA 12 Jam)" },
        { value: "URGENT", label: "Mendesak / Urgent (Target SLA 4 Jam)" },
      ],
    },
    {
      name: "subject",
      label: "Subjek Keluhan",
      type: "text",
      required: true,
      placeholder: "Ringkasan singkat kendala nasabah...",
    },
    {
      name: "description",
      label: "Kronologi / Rincian Masalah",
      type: "textarea",
      placeholder:
        "Tuliskan rincian keluhan, tuntutan nasabah, atau latar belakang kejadian...",
    },
  );

  await formDialog({
    title: "Buat Tiket Layanan Baru",
    fields,
    submitLabel: "Simpan & Buka Tiket",
    onSubmit: async (values) => {
      const payload = {
        customerId: customerId || values.customerId,
        branchId: user.branchId || values.branchId || undefined,
        category: values.category,
        priority: values.priority,
        subject: values.subject,
        description: values.description || undefined,
      };
      await api("/tickets", {
        method: "POST",
        idempotent: true,
        body: payload,
      });
      toast("Tiket berhasil dibuka");
      if (onSuccess) await onSuccess();
    },
  });
}
