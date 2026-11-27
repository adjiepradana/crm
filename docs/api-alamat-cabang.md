# Dokumentasi API Alamat Cabang — Raja Emas

## 1. Informasi Endpoint
- **URL Endpoint:** `https://rei-api.rajaemas.dev/api/branches.php`
- **Metode HTTP:** `GET`
- **Header Wajib:**
  - `Authorization: Bearer <TOKEN_ANDA>`
  - `Accept: application/json`

## 2. Contoh Request (`curl`)
```bash
curl -X GET "https://rei-api.rajaemas.dev/api/branches.php" \
  -H "Authorization: Bearer <TOKEN_ANDA>" \
  -H "Accept: application/json"
```

## 3. Struktur Respons JSON
Respons terdiri dari objek `summary` (ringkasan statistik pengambilan data) dan array `records` (daftar detail seluruh cabang).

### Ringkasan (`summary`)
| Field | Tipe | Contoh Nilai | Keterangan |
| :--- | :--- | :--- | :--- |
| `total` | `number` | `131` | Total data cabang yang tersedia |
| `fetched` | `number` | `131` | Jumlah data yang berhasil diambil |
| `uniqueIds` | `number` | `131` | Jumlah `id` cabang yang unik |
| `uniqueBranchNumbers` | `number` | `131` | Jumlah `branch_number` yang unik |
| `missingBranchCount` | `number` | `0` | Jumlah cabang tanpa nomor cabang |
| `duplicateGroups` | `number` | `0` | Jumlah grup data duplikat |
| `paginationIssues` | `array` | `[]` | Catatan masalah paginasi (jika ada) |

### Detail Item Cabang (`records[]`)
| Field | Tipe | Contoh Nilai | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `number` | `164` | ID unik record cabang |
| `branch_number` | `number` | `1` | Nomor urut/kode cabang |
| `title` | `string` | `"Jakarta Utara - Batavia PIK"` | Nama cabang |
| `address` | `string` | `"Rukan Golf Island Blok C No.36..."` | Alamat fisik lengkap cabang |
| `phone` | `string` | `"0822-9999-5125"` | Nomor telepon/WhatsApp cabang |
| `hours` | `string` | `"Jam Operasional : 10.00 - 21.00 WIB"` | Jam operasional (WIB/WITA/WIT) |
| `notes` | `string \| null` | `"BUKA SETIAP HARI"` | Catatan operasional tambahan |
| `map_link` | `string \| null` | `"https://maps.app.goo.gl/..."` | Tautan langsung Google Maps |
| `map_embed_url` | `string \| null` | `"https://maps.google.com/maps?q=..."` | URL iframe/embed peta |
| `sort_order` | `number` | `1` | Urutan tampilan cabang |
| `latitude` | `number \| null` | `-6.0952814` | Koordinat lintang |
| `longitude` | `number \| null` | `106.7387463` | Koordinat bujur |
| `status` | `string \| null` | `null` | Status cabang (umumnya `null` pada sampel) |
| `opening_date` | `string \| null` | `null` | Tanggal pembukaan cabang |
| `city` | `string \| null` | `"Kota Jakarta Utara"` | Nama kota/kabupaten |
| `province` | `string \| null` | `"DKI Jakarta"` | Nama provinsi |
| `district` | `string \| null` | `"Tanjung Priok"` | Nama kecamatan (bisa bernilai `null`) |
| `raw_title` | `string` | `"Jakarta Utara - Batavia PIK"` | Judul mentah sebelum pemrosesan |
| `is_junk` | `boolean` | `false` | Penanda data sampah/tidak valid (`false` = valid) |
| `distance_km` | `number \| null` | `null` | Jarak dalam kilometer (jika dihitung) |
| `missing_fields` | `array` | `[]` | Daftar field yang kosong pada record |

## 4. Contoh Payload Respons
```json
{
  "summary": {
    "total": 131,
    "fetched": 131,
    "uniqueIds": 131,
    "uniqueBranchNumbers": 131,
    "missingBranchCount": 0,
    "duplicateGroups": 0,
    "paginationIssues": []
  },
  "records": [
    {
      "id": 164,
      "branch_number": 1,
      "title": "Jakarta Utara - Batavia PIK",
      "address": "Rukan Golf Island Blok C No.36, Pantai Indah Kapuk, Jakarta Utara.",
      "phone": "0822-9999-5125",
      "hours": "Jam Operasional : 10.00 - 21.00 WIB",
      "notes": "BUKA SETIAP HARI",
      "map_link": "https://maps.app.goo.gl/3XNo4DWb8LheRtPu9",
      "map_embed_url": "https://maps.google.com/maps?q=Raja+Emas+batavia+PIK&t=m&z=14&output=embed&iwloc=near",
      "sort_order": 1,
      "latitude": -6.0952814,
      "longitude": 106.7387463,
      "status": null,
      "opening_date": null,
      "city": "Kota Jakarta Utara",
      "province": "DKI Jakarta",
      "district": null,
      "raw_title": "Jakarta Utara - Batavia PIK",
      "is_junk": false,
      "distance_km": null,
      "missing_fields": []
    }
  ]
}
```

## 5. Catatan Implementasi Frontend (`public/user-branch/`)
- **Filter Validasi:** Jangan menyaring cabang berdasarkan `status === 'active'` karena mayoritas bernilai `null`. Cukup saring dengan `!record.is_junk`.
- **Fallback Wilayah:** Sebagian record memiliki `district: null` atau ketidaksesuaian antara `city`/`province` dengan `title`/`address`. Gunakan `title` dan `address` sebagai informasi tampilan utama.
- **Pemetaan ke Modul:**
  - `id` & `branch_number` → identifier cabang yang diteruskan ke modul Transaksi & Pengiriman (JNE).
  - `title` → label pilihan pada dropdown cabang.
  - `address`, `phone`, `hours`, `notes`, `map_link` → detail informasi pada kartu cabang.