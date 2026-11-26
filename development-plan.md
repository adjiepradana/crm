# Rencana Pengembangan Berbasis Tahapan (Stage-by-Stage Plan) CRM RajaEmas.id
**Struktur Eksekusi Bertahap dengan Checkpoint & Quality Gate Pengujian**  
*Role: Principal Software Engineer & Senior Backend Engineer*  
*Target: Sistem Siap Produksi (Deadline Maksimal: 10 Hari, Fleksibel Lebih Cepat)*  
*Aturan Kerja: Setiap tahap diselesaikan → Sistem diuji bersama → Masuk tahap berikutnya.*

---

## 1. Alur Kerja Rekayasa (Engineering Workflow)

Setiap tahapan pengembangan akan mengikuti siklus disiplin berikut:
```mermaid
flowchart LR
    A["1. Eksekusi Kode & Migrasi"] --> B["2. Automated Unit/Integration Test"]
    B --> C["3. Notifikasi & Panduan Testing ke User"]
    C --> D{"4. Verifikasi User (Lulus?)"}
    D -- Ya --> E["5. Masuk Tahap Berikutnya"]
    D -- Ada Kendala --> A
```

1. **Implementasi Kode**: Backend Engineer mengimplementasikan skema, service, repositori, dan rute.
2. **Automated Verification**: Memastikan `npm test` dan linter lulus 100%.
3. **Penyampaian Sesi Testing**: Menginformasikan kepada Anda bahwa tahap telah selesai, beserta panduan langkah pengujian (skrip uji coba & navigasi UI/API).
4. **Quality Gate**: Melanjutkan ke tahap berikutnya hanya setelah hasil testing terverifikasi.

---

## 2. Rincian 6 Tahapan Pengembangan & Checkpoint Pengujian

---

### 🚀 TAHAP 1: Distributed Event Bus & Worker Engine (Redis Streams)
* **Objektif**: Mengubah event bus lokal `EventEmitter` menjadi antrean terdistribusi berbasis **Redis Streams**, menjamin pesan webhook tidak hilang saat worker crash atau dijalankan multi-proses.
* **Komponen yang Dibuat/Dimodifikasi**:
  - `src/infra/eventBus.redis.js` (Publisher `XADD`, Consumer `XREADGROUP`, ACK `XACK`).
  - Consumer Group `crm:workers` dan Dead-Letter Stream `crm:events:dlq`.
  - Wiring di `src/container.js` dan graceful shutdown drain di `src/server.js`.
* **Prosedur Testing yang Diberikan ke Anda**:
  - Jalankan test simulasi pengiriman webhook `commerce` dan `omnichannel`.
  - Verifikasi pesan masuk ke Redis Streams menggunakan `redis-cli xlen crm:events`.
  - Simulasi matikan worker paksa untuk membuktikan pesan antrean tidak hilang.

---

### 📱 TAHAP 2: Outbound Notification Dispatcher (WhatsApp & Email Engine)
* **Objektif**: Membangun modul pengiriman pesan keluar otomatis ke nasabah untuk konfirmasi janji temu cabang dan bukti transaksi buyback digital.
* **Komponen yang Dibuat/Dimodifikasi**:
  - Migrasi basis data `db/migrations/006_notifications.sql` (tabel `notification_logs`).
  - `src/modules/notifications/notification.service.js` dan adapter WhatsApp/Email.
  - Event listener otomatis: `APPOINTMENT_CREATED` (kirim konfirmasi) dan `APPRAISAL_STATUS_CHANGED` (saat `SETTLED` kirim struk digital).
* **Prosedur Testing yang Diberikan ke Anda**:
  - Buat janji temu baru di gerai via API/UI → Verifikasi log WhatsApp konfirmasi tercatat.
  - Selesaikan transaksi penaksiran ke `SETTLED` → Verifikasi log WhatsApp nota buyback terkirim dengan rincian emas dan poin loyalitas.

---

### 💰 TAHAP 3: Gold Reference Price Engine & Kalkulator Taksir Otomatis
* **Objektif**: Menyediakan data harga acuan pasar emas harian yang di-cache di Redis dan kalkulator taksir otomatis pada form penaksir cabang.
* **Komponen yang Dibuat/Dimodifikasi**:
  - Migrasi basis data `db/migrations/007_gold_pricing.sql` (tabel `gold_price_histories`).
  - `src/modules/pricing/goldPrice.service.js` dan endpoint `GET /api/v1/pricing/latest`.
  - Kalkulator domain `src/shared/pricing.js` (rumus hitung nilai dasar emas berdasarkan karatase, berat, dan marjin cabang).
  - Integrasi form penaksir di UI (`public/assets/js/views/appraisals.js`).
* **Prosedur Testing yang Diberikan ke Anda**:
  - Buka endpoint `GET /api/v1/pricing/latest` untuk memastikan harga acuan aktif.
  - Masuk ke menu **Appraisals** di browser, masukkan berat emas dan kadar karat → Verifikasi harga penawaran terisi otomatis tanpa perlu dihitung manual.

---

### 🎫 TAHAP 4: Customer Ticketing & SLA Escalation System (Layanan Komplain)
* **Objektif**: Membangun sistem pencatatan dan pelacakan komplain nasabah dengan batas waktu SLA dan eskalasi otomatis sesuai Bab 3.3 spesifikasi.
* **Komponen yang Dibuat/Dimodifikasi**:
  - Migrasi basis data `db/migrations/008_tickets.sql` (tabel `tickets` dan `ticket_messages`).
  - Modul `src/modules/tickets/` (repository, service, rute API, dan RBAC permissions).
  - Background worker pengecekan SLA `src/modules/tickets/sla.worker.js`.
  - Tampilan UI daftar dan detail tiket di dashboard.
* **Prosedur Testing yang Diberikan ke Anda**:
  - Login sebagai CS (`cs@rajaemas.id`), buat tiket keluhan nasabah baru.
  - Jalankan simulasi tiket melewati waktu SLA → Verifikasi status berubah menjadi `ESCALATED` dan Kepala Cabang menerima notifikasi alert.

---

### 🌐 TAHAP 5: Multi-Timezone Per Cabang (WIB/WITA/WIT) & Key Ring Rotation
* **Objektif**: Mendukung operasional gerai di zona WIB, WITA, dan WIT secara akurat serta memfasilitasi rotasi kunci enkripsi data sensitif (PII).
* **Komponen yang Dibuat/Dimodifikasi**:
  - Migrasi basis data `db/migrations/009_branch_timezone.sql` (kolom `timezone` di `branches`).
  - Penyesuaian query agregasi dashboard dan reservasi slot berbasis waktu lokal cabang.
  - Multi-key ring pada `createPiiCipher` (`src/security/crypto.js`) dan skrip CLI `scripts/rotate-pii-keys.js`.
* **Prosedur Testing yang Diberikan ke Anda**:
  - Buat jadwal janji temu di cabang zona WITA (Bali/Makassar) → Verifikasi slot waktu sesuai zona waktu lokal.
  - Jalankan skrip `node scripts/rotate-pii-keys.js` → Verifikasi ciphertext lama bertag `k1` berhasil diperbarui ke `k2` tanpa galat dekripsi.

---

### 🛡️ TAHAP 6: Hardening, Stress Testing & Production Sign-Off
* **Objektif**: Verifikasi menyeluruh terhadap stabilitas, integritas transaksi ACID, keamanan trigger audit, dan kepatuhan kode.
* **Komponen yang Dibuat/Dimodifikasi**:
  - Test suite integrasi lengkap di `test/`.
  - Simulasi uji beban konkurensi (mencegah overbooking dan double-approval).
  - Skrip uji coba pembobolan audit log (memastikan proteksi append-only trigger tetap aktif).
* **Prosedur Testing yang Diberikan ke Anda**:
  - Jalankan `npm run check` dan `npm test`.
  - Verifikasi laporan kesiapan rilis produksi akhir.

---

## 3. Matriks Status Eksekusi

| Tahap | Modul & Fokus Utama | Status | Quality Gate / Testing |
|:---:|---|:---:|---|
| **Tahap 1** | Redis Streams Event Bus & Worker Engine | 🟢 Selesai (Terverifikasi) | Verifikasi antrean stream & ketahanan crash worker |
| **Tahap 2** | Outbound Notification Dispatcher (WA/Email) | 🟢 Selesai (Terverifikasi) | Verifikasi log pengiriman notifikasi janji temu & buyback |
| **Tahap 3** | Gold Reference Price & Kalkulator Taksir | 🟢 Selesai (Menunggu Testing) | Verifikasi auto-calculate harga di form penaksir |
| **Tahap 4** | Manajemen Tiket Komplain & Eskalasi SLA | 🟡 Siap Dimulai Berikutnya | Verifikasi lifecycle tiket & alert eskalasi keterlambatan |
| **Tahap 5** | Multi-Timezone (WIB/WITA/WIT) & Key Rotation | ⚪ Menunggu Tahap 4 | Verifikasi jadwal lokal gerai & eksekusi rotasi kunci PII |
| **Tahap 6** | Hardening, Concurrency Stress Test & Rilis | ⚪ Menunggu Tahap 5 | Verifikasi akhir seluruh skenario & sign-off produksi |
