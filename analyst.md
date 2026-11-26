# Laporan Analisis Arsitektur & Rencana Pengembangan CRM RajaEmas.id
**Dokumen Referensi Teknis & Rencana Strategis Rekayasa Perangkat Lunak**  
*Peran: Principal Software Engineer & Senior Backend Engineer*  
*Versi Dokumen: 1.0.0 | Tanggal: 26 November 2026*

---

## 1. Ringkasan Eksekutif & Evaluasi Kematangan Sistem

Sistem Customer Relationship Management (CRM) RajaEmas.id dirancang sebagai platform terpusat untuk mengelola profil nasabah (Customer 360), pencatatan taksir dan transaksi *buyback* emas, reservasi kunjungan gerai cabang, serta integrasi omnichannel.

Implementasi kode saat ini mengadopsi filosofi **Native Node.js (Node.js 22 LTS)** dengan dependensi pihak ketiga minimal (*zero-bloat runtime dependencies*, hanya `pg` dan driver `redis` opsional). Evaluasi rekayasa menunjukkan bahwa fondasi arsitektur memiliki disiplin pemisahan tanggung jawab (*Separation of Concerns*) dan kepatuhan privasi data (UU PDP) yang sangat tinggi. Namun, terdapat kesenjangan teknis pada skalabilitas *event-driven*, ketiadaan pengiriman pesan keluar (*outbound dispatcher*), belum adanya mesin harga acuan emas harian, dan sistem manajemen tiket/eskalasi komplain.

### Skor Kematangan Arsitektur

| Domain Arsitektur | Skor (1-10) | Status Evaluasi | Catatan Kritis |
|---|:---:|---|---|
| **Clean Layered Architecture** | **9.5** | Matang | Dependensi satu arah yang ketat: Transport → Middleware → Domain Service → Repository. |
| **Keamanan & Kepatuhan UU PDP** | **9.8** | Sangat Matang | Enkripsi AES-256-GCM berbasis AAD, blind index HMAC-SHA256, data masking default, append-only audit log. |
| **Integritas Transaksi & Data Relasional** | **9.2** | Matang | Pola Unit of Work (UoW) atomik, baris terkunci deterministik (`FOR UPDATE`), trigger pencegah mutasi audit. |
| **Event-Driven & Distributed Scaling** | **6.5** | Perlu Peningkatan | Event bus saat ini masih *in-memory* (`EventEmitter`), belum terdistribusi antar-worker/instance. |
| **Kemampuan Omnichannel** | **6.0** | Parsial | Penanganan webhook *inbound* aman dan idempoten, namun belum memiliki modul *outbound dispatch* (WhatsApp/Email). |
| **Domain Intelligence (Pricing & Retention)** | **5.5** | Perlu Peningkatan | Penaksiran masih manual, belum ada engine harga acuan emas harian dan otomasi retensi CRM aktif. |

---

## 2. Analisis Arsitektur Berjalan

### 2.1. Lapisan Transport & Core Routing (`src/core/`)
- **Custom Radix-Tree Router (`src/core/http/router.js`)**: Pemetaan rute deterministik yang memprioritaskan segmen statis dibanding parameter dinamis dengan kemampuan *backtracking*, penguraian parameter URL, dan pencegahan duplikasi rute saat bootstrap.
- **Pipeline Middleware Engine (`src/core/http/pipeline.js`)**: Mengimplementasikan model *onion compose* asinkron tanpa *framework overhead*, mengelola aliran `ctx` (request-id, log akses, batas body, CSP, CORS, rate limiter).
- **Standardized Response Envelope (`src/core/http/response.js`)**: Format seragam untuk seluruh API: `{ success, code, requestId, data, meta }`.
- **Strict Schema Validation (`src/core/validation.js`)**: Sanitasi tipe data, normalisasi nomor telepon/email, dan penolakan *unknown fields* secara ketat.

### 2.2. Keamanan Kriptografi, Privasi & Kepatuhan UU PDP (`src/security/`)
- **Enkripsi PII AES-256-GCM (`src/security/crypto.js`)**: Format penyimpanan `v1.<keyId>.<iv>.<authTag>.<ciphertext>`. Setiap kolom sensitif (telepon, NIK, alamat) menggunakan *Additional Authenticated Data* (AAD) spesifik kolom, mencegah pemindahan ciphertext antar-kolom.
- **Blind Index (HMAC-SHA256)**: Mengindeks nomor telepon dan NIK secara deterministik dan terpisah per *domain hash space*, memungkinkan pencarian eksak tanpa membuka dekripsi di database.
- **Data Masking & Audited Reveal**: Format tersamar secara default (`+62 ••• •••• 1234`). Pembukaan PII penuh (`POST /customers/:id/pii/reveal`) dicatat ke `audit_logs` dengan aksi `CUSTOMER_PII_REVEALED`.
- **Prinsip Minimisasi Data**: Data agama dan status perkawinan sengaja tidak disimpan untuk mematuhi UU Pelindungan Data Pribadi (UU PDP).

### 2.3. Model Data & Integritas Transaksi (`db/migrations/` & `src/infra/`)
- **Unit of Work & ACID Compliance (`src/infra/unitOfWork.js`)**: Menjamin konsistensi atomik saat pembaruan transaksi *buyback* berdampak pada kenaikan poin loyalitas, penyesuaian tier keanggotaan, penambahan klaster kanal, dan pencatatan riwayat audit.
- **Append-Only Audit Logs (`db/migrations/001_init.sql`)**: Tabel `audit_logs` dilindungi database trigger level *statement* yang menggugurkan operasi `UPDATE`, `DELETE`, dan `TRUNCATE`.
- **Idempotensi & Concurrency Control (`src/middleware/idempotency.js`)**: Mencegah pemrosesan ganda pada mutasi janji temu dan taksiran emas melalui header `Idempotency-Key` dengan kunci terdistribusi.

### 2.4. Ekosistem Klaster & Integrasi Sistem Partner (`002` - `005`)
- **Klaster Nasabah Berbasis Kanal (`src/shared/segments.js`)**: Klaster diturunkan secara dinamis dari histori transaksi (`STORE`, `MOBILE_APP`, `ECOMMERCE`, `MULTI`, `NONE`) menggunakan operasi aritmatika *bitmask*.
- **Pertukaran Data Dua Arah**:
  - *Inbound pull*: Penarikan data nasabah dari API sistem lain dengan proteksi SSRF (DNS lookup guard ke alamat privat/loopback/link-local, batas ukuran respon 10 MB, dan batas waktu 15 detik).
  - *Outbound API (API Key)*: Akses API Partner berbasis *opaque cursor* (`updated_at`, `id`) dan *hashed API keys* (`rei_<prefix>_<secret>`) dengan pembatasan hak akses (*scopes*: `customers:read`, `customers:read:pii`).

---

## 3. Matriks Kesenjangan (Spesifikasi vs Implementasi)

| Komponen Dokumen Spesifikasi | Status Implementasi | Analisis Kesenjangan |
|---|:---:|---|
| **Customer 360 & Master Profil** | 100% Selesai | Sudah mencakup PII encryption, KYC, blind index, timeline terpadu. |
| **RBAC & Lingkup Cabang** | 100% Selesai | Pembatasan akses berbasis peran dan cabang terisolasi rapi. |
| **Janji Temu Cabang (Appointments)** | 100% Selesai | Kapasitas per slot, *concurrency lock*, mesin status transisi lengkap. |
| **Taksiran & Transaksi Buyback** | 70% Parsial | Alur pencatatan dan *settlement* selesai, **tetapi belum ada mesin kalkulasi harga acuan emas harian otomatis**. |
| **Integrasi Webhook Omnichannel & Commerce** | 60% Parsial | Webhook masuk (*inbound*) & verifikasi HMAC selesai. **Belum ada modul pengiriman pesan keluar (*outbound dispatcher*)**. |
| **Ticketing & Penanganan Komplain** | 0% Belum Ada | Disebutkan pada Bab 3.3 spesifikasi, namun saat ini baru ada entitas `customer_interactions` pasif tanpa SLA dan status tiket. |
| **Cache Harga Acuan Harian (Gold Spot Price)** | 0% Belum Ada | Disebutkan pada Bab 2 spesifikasi (*cache konfigurasi harga acuan harian*), belum diimplementasikan di Redis/Database. |
| **Event Bus Lintas Instance (Redis Streams)** | 50% Parsial | Masih berbasis `node:events` lokal (in-memory). Pada mode cluster/multi-container, event tidak tersinkronisasi. |
| **Otomasi Retensi & Analitik CRM (Fase 3)** | 0% Belum Ada | Segmentasi loyalitas berjalan reaktif, belum ada *scheduler/job* untuk pengingat tindak lanjut pasca-transaksi dan laporan cabang komprehensif. |

---

## 4. Temuan Kritis & Technical Debt (Hambatan Utama)

1. **In-Memory Event Bus Membatasi Skalabilitas Horisontal**:
   `src/infra/eventBus.js` menggunakan `EventEmitter` memori lokal. Pada arsitektur multi-worker (`node:cluster`) atau multi-pod kontainer, event yang dipublikasikan oleh Worker A tidak akan diterima oleh Worker B. Kegagalan proses akan menghilangkan antrean event secara permanen.
2. **Ketiadaan Engine Harga Acuan Emas (Daily Gold Spot Price)**:
   Penaksir di cabang memasukkan harga penawaran (`offeredPrice`) secara manual tanpa validasi terhadap harga pasar emas dunia atau harga buyback acuan Antam/UBS. Hal ini menimbulkan risiko disparitas harga antar-cabang dan potensi *human error*.
3. **Keterbatasan Key Rotation pada `createPiiCipher`**:
   Di `src/security/crypto.js`, fungsi `decrypt()` mewajibkan `kid === keyId`. Jika kunci dirotasi (misal dari `k1` ke `k2`), ciphertext lama bertag `k1` akan ditolak. Diperlukan implementasi **Key Ring** (mendukung beberapa kunci dekripsi lama sekaligus, namun enkripsi data baru selalu memakai kunci aktif).
4. **Hardcoded Timezone `Asia/Jakarta` (WIB)**:
   `src/shared/sql.js` menetapkan zona waktu tunggal `Asia/Jakarta`. Untuk cabang RajaEmas di wilayah Indonesia Tengah (WITA) dan Indonesia Timur (WIT), jadwal janji temu dan perhitungan cut-off harian berpotensi mengalami selisih 1-2 jam.
5. **Ketiadaan Engine Pengiriman Pesan Keluar (Outbound Notification)**:
   CRM belum memiliki modul klien keluar untuk mengirimkan notifikasi konfirmasi booking janji temu, pengingat kunjungan, bukti transaksi buyback, atau promosi harga emas via WhatsApp/SMS/Email.

---

## 5. Rencana Induk & Roadmap Pengembangan (Staged Roadmap)

```
┌────────────────────────────────────────────────────────────────────────┐
│ TAHAP 1: KEANDALAN SISTEM & OMNICHANNEL OUTBOUND (Fase 2 Lanjutan)     │
│ - Redis Streams Distributed Event Bus & Worker Pool                    │
│ - Outbound Notification Dispatcher (WhatsApp / Email / SMS)            │
│ - Modul Manajemen Tiket Layanan & Eskalasi Komplain Nasabah            │
│ - Dukungan Multi-Timezone Dinamis per Cabang (WIB / WITA / WIT)       │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ TAHAP 2: PRICING ENGINE, RETENSI OTOMATIS & ANALITIK (Fase 3)          │
│ - Integrasi Feed Harga Emas Acuan Harian (Antam/UBS/Spot) & Cache Redis │
│ - Kalkulator Taksir Otomatis Berdasarkan Karatase, Berat & Marjin      │
│ - Mesin Otomasi Retensi Nasabah (Drip Campaign & Re-engagement Alert)  │
│ - Dashboard Analitik Performa Cabang & Analisis Kohort Retensi         │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ TAHAP 3: ENTERPRISE SECURITY, OPERASIONAL & CI/CD HARDENING            │
│ - PII Multi-Key Ring & Background Re-encryption Worker (Key Rotation)  │
│ - Observabilitas Terstandar: Prometheus /metrics & OpenTelemetry       │
│ - Pemisahan Runtime API Server vs Background Worker Process            │
│ - Pipeline CI/CD Otomatis (Lint, Format, Unit Test, Test DB Migrasi)   │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Detail Spesifikasi Teknis Rencana Pengembangan

### Tahap 1: Keandalan Sistem & Omnichannel Outbound (Estimasi: 2 - 3 Minggu)

#### 1.1. Redis Streams Distributed Event Bus
- **Tujuan**: Menggantikan `EventEmitter` lokal dengan Redis Streams (`XADD`, `XREADGROUP`, `XACK`).
- **Komponen**:
  - `src/infra/eventBus.redis.js`: Publikasi event ke stream `crm:events`.
  - Consumer Group `crm-workers`: Menjamin pemrosesan *at-least-once* dengan *dead-letter stream* (`crm:events:dlq`) setelah 3 kali percobaan gagal.
  - *Fallback Graceful*: Tetap menggunakan memory bus jika `REDIS_URL` tidak dikonfigurasi (lingkungan lokal).

#### 1.2. Outbound Notification Dispatcher
- **Tujuan**: Mengirim pesan otomatis kepada nasabah melalui WhatsApp Business API dan Email transaksional.
- **Komponen Baru**:
  - `src/modules/notifications/notification.service.js`
  - `src/modules/notifications/adapters/whatsapp.adapter.js` (Qiscus / WABA / Provider lokal)
  - `src/modules/notifications/adapters/email.adapter.js` (SMTP / Amazon SES)
- **Use Cases**:
  - Pengingat otomatis jadwal janji temu cabang ($H-1$ hari dan $H-2$ jam).
  - Pengiriman bukti taksiran dan rincian transaksi *buyback* berstatus `SETTLED`.
  - Verifikasi perubahan nomor telepon atau reset password staf.

#### 1.3. Modul Manajemen Tiket Layanan (Ticketing Service)
- **Tujuan**: Menyediakan penanganan komplain nasabah dengan SLA terukur sesuai Bab 3.3 spesifikasi arsitektur.
- **Skema Database Baru (`db/migrations/006_tickets.sql`)**:
  - Tabel `tickets`: `ticket_id`, `ticket_number`, `customer_id`, `branch_id`, `category` (TRANSACTION, APPRAISAL, SERVICE, OTHER), `priority` (LOW, MEDIUM, HIGH, URGENT), `status` (`OPEN`, `IN_PROGRESS`, `ESCALATED`, `RESOLVED`, `CLOSED`), `assigned_to`, `sla_due_at`, `resolved_at`.
  - Tabel `ticket_messages`: Riwayat percakapan/catatan penanganan internal.

#### 1.4. Zona Waktu Dinamis per Cabang
- **Modifikasi Database**: Tambahkan kolom `timezone varchar(32) NOT NULL DEFAULT 'Asia/Jakarta'` pada tabel `branches`.
- **Implementasi**: Gantikan konstanta `BUSINESS_TZ` statis pada query repositori dengan zona waktu cabang terkait (`Asia/Jakarta`, `Asia/Makassar`, `Asia/Jayapura`).

---

### Tahap 2: Gold Pricing Engine, Otomasi Retensi & Analitik (Estimasi: 3 - 4 Minggu)

#### 2.1. Feed Harga Emas Acuan & Kalkulator Taksir
- **Tujuan**: Menjamin konsistensi harga penawaran buyback emas di seluruh gerai RajaEmas.id.
- **Komponen Baru**:
  - `src/modules/pricing/goldPrice.service.js`: Background task periodik (setiap 30-60 menit) yang menarik harga emas acuan dan menyimpannya di Redis (`gold:price:latest`) serta tabel `gold_price_histories`.
  - **Formula Kalkulator Taksir**:
    $$\text{Nilai Murni Dasar} = \text{Berat (gram)} \times \left(\frac{\text{Karat}}{24}\right) \times \text{Harga Acuan 24K}$$
    $$\text{Rekomendasi Penawaran} = \text{Nilai Murni Dasar} \times (1 - \text{Margin Standar Cabang})$$
  - Penaksir di cabang mendapatkan angka acuan otomatis pada form penaksiran, dengan batas toleransi penyesuaian (*override limit*) yang membutuhkan persetujuan Kepala Cabang jika melebihi ambang batas.

#### 2.2. Mesin Otomasi Retensi CRM (Customer Lifecycle & Retention)
- **Komponen Baru**: `src/modules/retention/retention.worker.js`.
- **Skenario Otomasi**:
  - **Re-engagement Trigger**: Deteksi nasabah non-aktif ($>90$ hari tanpa transaksi) pada saat tren harga emas sedang naik, memicu notifikasi personalisasi penawaran *buyback*.
  - **Post-Transaction Follow-up (CSAT)**: Mengirimkan tautan survei kepuasan pelanggan 24 jam setelah kunjungan selesai.
  - **Loyalty Tier Milestone**: Mengirimkan apresiasi dan penjelasan keuntungan baru saat nasabah naik ke tier *Silver*, *Gold*, atau *Platinum*.

#### 2.3. Dashboard Analitik Kinerja Cabang
- **Metrik Baru**:
  - Tingkat Konversi Taksiran: $\frac{\text{Appraisals SETTLED}}{\text{Total Appraisals Recorded}} \times 100\%$
  - Rata-rata Durasi Layanan Cabang (dari `CHECKED_IN` sampai `COMPLETED`).
  - Analisis Kohort Nasabah: Memetakan frekuensi nasabah kembali bertransaksi dalam horizon 30, 60, dan 90 hari.

---

### Tahap 3: Enterprise Hardening, Keamanan & CI/CD (Estimasi: 2 Minggu)

#### 3.1. PII Multi-Key Ring & Automated Key Rotation
- **Modifikasi Kriptografi**:
  - Mendukung struktur konfigurasi: `{ activeKeyId: 'k2', keys: { k1: Buffer(...), k2: Buffer(...) } }`.
  - Operasi enkripsi selalu menggunakan `activeKeyId`.
  - Operasi dekripsi membaca `kid` dari envelope ciphertext dan memilih kunci yang sesuai dari kamus `keys`.
- **Skrip Pembaruan Data (`scripts/rotate-pii-keys.js`)**:
  - Membaca baris dengan ciphertext bertag lama, mendekripsi dengan kunci lama, mengenkripsi ulang dengan kunci aktif, dan memperbarui database secara *batched* dan terkontrol.

#### 3.2. Observabilitas Produksi
- **Prometheus Metrics (`/metrics`)**: Menyajikan metrik `http_request_duration_seconds`, `db_pool_active_connections`, `events_processed_total`, dan `cache_hits_total`.
- **W3C Distributed Tracing**: Meneruskan header `traceparent` dari gateway load balancer ke log terstruktur.

#### 3.3. Pemisahan Proses Produksi
- Menjalankan kontainer terpisah:
  - **Kontainer API Web**: Menangani lalu lintas HTTP eksternal dan webhook.
  - **Kontainer Worker Latar Belakang**: Menangani antrean Redis Streams, sinkronisasi partner API terjadwal, dan kalkulasi harga emas harian.

---

## 7. Rekomendasi Arsitektural untuk Tim Pengembang

1. **Konsistensi Dependensi Native**: Jangan mengganti modul native (`node:http`, `node:crypto`, `node:stream`) dengan Express/Nest.js. Arsitektur yang ada saat ini telah terbukti sangat efisien, mudah di-audit, dan memiliki jejak memori yang sangat hemat.
2. **Disiplin Parameterized Query**: Seluruh penambahan endpoint atau repositori baru wajib menggunakan query berparameter PostgreSQL (`$1, $2, ...`) guna menjamin tidak adanya celah *SQL Injection*.
3. **Penyimpanan Nilai Uang Menggunakan Numeric Presisi**: Seluruh nilai transaksi dan harga emas wajib menggunakan tipe data database `numeric(16,2)` atau `numeric(10,3)` untuk gramatur emas, guna menghindari *floating-point rounding errors*.
