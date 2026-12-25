# Panduan Migrasi Penyimpanan T-05 (Split 4 Tab Google Sheets)

Dokumen ini menjelaskan cara memigrasikan penyimpanan operasional DigiChoice dari format lama 1 tab blob (`__DC_SYNC_STATE__`) ke 4 tab terstruktur tanpa downtime dan tanpa risiko kehilangan data.

## 1. Struktur Tab Baru (T-05)

Semua tab bersifat tersembunyi (*hidden sheet*) dan dikelola otomatis oleh `google-apps-script/Code.gs` (Revisi 15) menggunakan operasi batch `getValues()` / `setValues()`.

| Nama Tab | Primary Key | Kolom Header | Strategi Tulis |
| :--- | :--- | :--- | :--- |
| `Store_Meta` | `key` | `key`, `value`, `updatedAt` | Upsert key-value (`version`, `revisionEpoch`, `nextBatchNumber`, `masterRevision`, `updatedAt`, `sohExplicitlyCleared`, `promoExplicitlyCleared`, `dailyOps`, `staffPresets`, serta chunked `activityHistory_*` & `sohDeductionLogs_*` maks 40.000 karakter/sel) |
| `Active_Batches` | `batchId` | `batchId`, `batchNumber`, `staffName`, `status`, `version`, `updatedAt`, `createdAt`, `etpCompletedAt`, `itemsCount`, `payloadJson` | Upsert/hapus per `batch.id` (replace penuh hanya saat `EOD_RUN` / `EOD_AUTO` / adopsi awal) |
| `SOH_Items` | `normalizedSku` | `normalizedSku`, `sku`, `productName`, `itemType`, `category`, `lob`, `brand`, `onHandQty`, `unitPrice`, `updatedAt`, `extraJson` | Update **delta qty** per `normalizedSku` saat `COMPLETE_ETP`, perubahan status batch, atau hapus batch; replace penuh hanya saat `UPLOAD_SOH`, `CLEAR_SOH`, atau `SEED_DEFAULT_SOH` |
| `Active_Promos` | `promoId` | `promoId`, `code`, `title`, `scope`, `promoType`, `isActive`, `discountType`, `discountValue`, `minTransaction`, `periodLabel`, `updatedAt`, `payloadJson` | Ditulis ulang **hanya** saat `UPLOAD_PROMO` / `CLEAR_PROMO`; `TOGGLE_PROMO` hanya memperbarui 1 baris |

> Catatan: tidak ada lagi satu sel JSON raksasa yang rawan menabrak batas 50.000 karakter Google Sheets.

## 2. Langkah Migrasi (Zero-Downtime)

1. **Cadangkan Spreadsheet**
   - Buka Google Sheets **Master Database - DigiChoice**.
   - Klik **File -> Make a copy** sebagai cadangan pra-migrasi.

2. **Deploy `google-apps-script/Code.gs` (Revisi 15)**
   - Buka **Extensions -> Apps Script**.
   - Ganti seluruh isi `Code.gs` dengan isi terbaru dari repo (`google-apps-script/Code.gs`).
   - Klik **Save (Ctrl+S)**.
   - Pastikan **Project Settings -> Script Properties -> `SYNC_SECRET`** sama persis dengan `GOOGLE_APPS_SCRIPT_SECRET` di server.
   - Klik **Deploy -> Manage deployments -> Edit (ikon pensil) -> Version: `New version` -> Deploy** (`Execute as: Me`, `Who has access: Anyone`).

3. **Pastikan Dual-Read Berjalan Normal**
   - Sebelum migrasi data dijalankan, server DigiChoice tetap dapat membaca data aktif dari `__DC_SYNC_STATE__` secara otomatis (dual-read fallback) dan mencatat peringatan jelas di log server:
     `[store-ops][T-05-DUAL-READ] ... menggunakan fallback baca format lama (__DC_SYNC_STATE__)`.
   - Tidak ada data operasional aktif yang terhapus atau tertimpa.

4. **Jalankan Migrasi 1-Klik**
   - Di editor Apps Script, pilih fungsi **`migrateLegacyStateToSplitTabs`** pada dropdown fungsi di toolbar atas.
   - Klik **Run**.
   - Periksa **Execution log** dan pastikan output berstatus `"ok": true` beserta jumlah baris `metaRows`, `batchRows`, `sohRows`, dan `promoRows`.
   - Tab lama `__DC_SYNC_STATE__` **tidak dihapus** oleh skrip agar tetap bisa dipakai untuk rollback bila dibutuhkan.

5. **Verifikasi 4 Tab & Endpoint Health**
   - Di Google Sheets, buka **View -> Hidden sheets** lalu pastikan ke-4 tab (`Store_Meta`, `Active_Batches`, `SOH_Items`, `Active_Promos`) sudah terisi header dan data yang sesuai.
   - Panggil `GET <URL_APPS_SCRIPT>` (Web App `/exec`) dan pastikan respons memuat `"version": "revisi-15-t05"` serta `"storageFormat": "split_v1"`.
   - Cek endpoint health DigiChoice (`/api/store-ops/health` dengan sesi SPV) dan pastikan `storageFormat: "split_v1"` serta `legacyDualReadFallback` tidak lagi muncul.

6. **Verifikasi Operasional Toko**
   - Lakukan 1 uji transaksi (`UPSERT_BATCH` -> `COMPLETE_ETP`): pastikan hanya baris batch terkait di `Active_Batches` dan kolom `onHandQty` + `updatedAt` di `SOH_Items` yang berubah, sementara `Active_Promos` tidak ditulis ulang.
   - Pastikan `UPLOAD_PROMO` / `CLEAR_PROMO` tetap memperbarui tab `Active_Promos` dengan benar.

## 3. Rollback Aman (Jika Diperlukan)

- Apabila ditemukan kendala setelah migrasi, cukup redeploy versi Apps Script Revisi 14 dari **Deploy -> Manage deployments -> Manage versions**.
- Server DigiChoice secara otomatis mendeteksi `UNSUPPORTED_ACTION` untuk `patchOpsState` dan kembali menggunakan fallback `setOpsState` / `getOpsState` dengan tab arsip `__DC_SYNC_STATE__` disertai peringatan log `[store-ops][T-05-DUAL-WRITE-FALLBACK]`.

## 4. Kontrak Action Apps Script Revisi 15

- `getOpsMeta` -> membaca `Store_Meta` (fallback ke `__DC_SYNC_STATE__` bila belum ada)
- `getOpsState` / `getOpsTables` -> membaca 4 tab via batch `getValues()` (fallback ke `__DC_SYNC_STATE__`)
- `patchOpsState` -> menulis perubahan minimal dengan `LockService`, `expectedVersion` (optimistic concurrency), dan pengaman `PROTECTED_SOH_WIPE`
- `setOpsState` -> tetap dipertahankan untuk kompatibilitas mundur dan otomatis mencerminkan data ke 4 tab bila `Store_Meta` sudah aktif
- `replacePriceList` -> tidak berubah (khusus 3 tab Price List resmi)
