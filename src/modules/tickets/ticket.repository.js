const SELECT_TICKET = `
  SELECT t.ticket_id, t.ticket_no, t.customer_id, c.full_name AS customer_name,
         t.branch_id, b.branch_code, b.name AS branch_name,
         t.category, t.priority, t.status, t.subject, t.description,
         t.assigned_to, u.full_name AS assigned_to_name,
         t.sla_hours, t.sla_due_at, t.resolved_at,
         t.created_by, cb.full_name AS created_by_name,
         t.created_at, t.updated_at
  FROM tickets t
  JOIN customers c ON c.customer_id = t.customer_id
  LEFT JOIN branches b ON b.branch_id = t.branch_id
  LEFT JOIN users u ON u.user_id = t.assigned_to
  LEFT JOIN users cb ON cb.user_id = t.created_by`;

const SELECT_MESSAGE = `
  SELECT m.message_id, m.ticket_id, m.sender_id, m.sender_type,
         m.message, m.is_internal, m.created_at,
         u.full_name AS sender_name
  FROM ticket_messages m
  LEFT JOIN users u ON u.user_id = m.sender_id`;

const toTicket = (row) =>
  row && {
    id: row.ticket_id,
    ticketNo: row.ticket_no,
    customerId: row.customer_id,
    customerName: row.customer_name,
    branchId: row.branch_id,
    branchCode: row.branch_code,
    branchName: row.branch_name,
    category: row.category,
    priority: row.priority,
    status: row.status,
    subject: row.subject,
    description: row.description,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name,
    slaHours: row.sla_hours,
    slaDueAt: row.sla_due_at,
    resolvedAt: row.resolved_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

const toMessage = (row) =>
  row && {
    id: row.message_id,
    ticketId: row.ticket_id,
    senderId: row.sender_id,
    senderName:
      row.sender_name ?? (row.sender_type === "SYSTEM" ? "System" : "Customer"),
    senderType: row.sender_type,
    message: row.message,
    isInternal: row.is_internal,
    createdAt: row.created_at,
  };

export function createTicketRepository(db) {
  return Object.freeze({
    async nextTicketNo() {
      try {
        const { rows } = await db.query(
          `SELECT 'TIK-' || to_char(CURRENT_DATE, 'YYYYMM') || '-' || lpad(nextval('ticket_number_seq')::text, 4, '0') AS ticket_no`,
        );
        return rows[0].ticket_no;
      } catch {
        const yyyymm = new Date().toISOString().slice(0, 7).replace("-", "");
        const rand = Math.floor(1000 + Math.random() * 9000);
        return `TIK-${yyyymm}-${rand}`;
      }
    },

    async findById(id, { forUpdate = false } = {}) {
      const { rows } = await db.query(
        `${SELECT_TICKET} WHERE t.ticket_id = $1 ${forUpdate ? "FOR UPDATE OF t" : ""}`,
        [id],
      );
      return toTicket(rows[0]) ?? null;
    },

    async findByTicketNo(ticketNo) {
      const { rows } = await db.query(
        `${SELECT_TICKET} WHERE t.ticket_no = $1`,
        [ticketNo],
      );
      return toTicket(rows[0]) ?? null;
    },

    async list({
      branchId,
      customerId,
      status,
      priority,
      category,
      assignedTo,
      limit = 50,
      offset = 0,
    } = {}) {
      const clauses = [];
      const params = [];
      let idx = 1;

      if (branchId) {
        clauses.push(`t.branch_id = $${idx++}`);
        params.push(branchId);
      }
      if (customerId) {
        clauses.push(`t.customer_id = $${idx++}`);
        params.push(customerId);
      }
      if (status) {
        clauses.push(`t.status = $${idx++}`);
        params.push(status);
      }
      if (priority) {
        clauses.push(`t.priority = $${idx++}`);
        params.push(priority);
      }
      if (category) {
        clauses.push(`t.category = $${idx++}`);
        params.push(category);
      }
      if (assignedTo) {
        clauses.push(`t.assigned_to = $${idx++}`);
        params.push(assignedTo);
      }

      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const query = `
        ${SELECT_TICKET}
        ${where}
        ORDER BY t.created_at DESC
        LIMIT $${idx++} OFFSET $${idx++}
      `;
      params.push(limit, offset);

      const { rows } = await db.query(query, params);
      return rows.map(toTicket);
    },

    async insert({
      ticketNo,
      customerId,
      branchId,
      category,
      priority = "MEDIUM",
      status = "OPEN",
      subject,
      description,
      assignedTo,
      slaHours,
      slaDueAt,
      createdBy,
    }) {
      const no = ticketNo ?? (await this.nextTicketNo());
      const { rows } = await db.query(
        `INSERT INTO tickets
           (ticket_no, customer_id, branch_id, category, priority, status,
            subject, description, assigned_to, sla_hours, sla_due_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING ticket_id`,
        [
          no,
          customerId,
          branchId ?? null,
          category,
          priority,
          status,
          subject,
          description ?? null,
          assignedTo ?? null,
          slaHours,
          slaDueAt,
          createdBy ?? null,
        ],
      );
      return this.findById(rows[0].ticket_id);
    },

    async updateStatus(id, { status, resolvedAt = null }) {
      await db.query(
        `UPDATE tickets
         SET status = $2,
             resolved_at = $3,
             updated_at = now()
         WHERE ticket_id = $1`,
        [id, status, resolvedAt],
      );
      return this.findById(id);
    },

    async addMessage({
      ticketId,
      senderId = null,
      senderType = "STAFF",
      message,
      isInternal = false,
    }) {
      const { rows } = await db.query(
        `INSERT INTO ticket_messages
           (ticket_id, sender_id, sender_type, message, is_internal)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING message_id`,
        [ticketId, senderId, senderType, message, isInternal],
      );
      return this.findMessageById(rows[0].message_id);
    },

    async findMessageById(messageId) {
      const { rows } = await db.query(
        `${SELECT_MESSAGE} WHERE m.message_id = $1`,
        [messageId],
      );
      return toMessage(rows[0]) ?? null;
    },

    async listMessages(ticketId, { includeInternal = true } = {}) {
      const { rows } = await db.query(
        `${SELECT_MESSAGE}
         WHERE m.ticket_id = $1
           AND ($2::boolean = true OR m.is_internal = false)
         ORDER BY m.created_at ASC`,
        [ticketId, includeInternal],
      );
      return rows.map(toMessage);
    },

    async findBreachedTickets() {
      const { rows } = await db.query(
        `${SELECT_TICKET}
         WHERE t.status IN ('OPEN', 'IN_PROGRESS')
           AND t.sla_due_at < now()
         ORDER BY t.sla_due_at ASC`,
      );
      return rows.map(toTicket);
    },
  });
}
