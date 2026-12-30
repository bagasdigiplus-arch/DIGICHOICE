// src/types/ascg.ts

export type SegmenTarget = "Base/Entry" | "Pro/Flagship" | "Ecosystem";

export type AppleLobCategory = "iPhone" | "iPad" | "MacBook" | "Apple Watch" | "AirPods";

export type AccessoryCategory5 =
  | "Casing"
  | "Adapter & Kabel"
  | "Screen Protector"
  | "Lens Protector"
  | "Apple Watch Strap";

export interface MasterDevice {
  Device_ID: string;
  SAP_Article: string;
  Barcode_EAN: string;
  UPC?: string;                        // Kolom B (1. Master Devices: S/N / UPC)
  Kategori: AppleLobCategory;
  Seri_Keluarga: string;
  Model_Varian: string;
  Segmen_Target: SegmenTarget;
  Storage: string;
  Warna?: string;                      // Kolom G (1. Master Devices)
  MSRP_Normal: number;                 // Kolom H
  Harga_SRP_Promo: number;             // Kolom I
  Nominal_Diskon?: number;             // Kolom J
  Periode_Promo?: string;              // Kolom K
  Status_SKU?: "Active" | "Promo" | "EOL" | (string & {}); // Kolom L
  Tahun_Rilis?: string;                // Kolom M
  Casing_Compatibility_Tier: string;
  Layar_Refresh_Rate: string;          // Kolom N
  Chipset_AI: string;                  // Kolom O
  Kamera_Utama: string;                // Kolom P
  Baterai_Port: string;                // Kolom Q
  Material: string;                    // Kolom R
  Key_Selling_Points?: string;         // Kolom S
  Rekomendasi_Bundling?: string;       // Kolom T
  Remarks?: string;
}

export interface PricelistDeviceRow {
  SAP_Article: string;
  SAP_Description: string;
  Category: AppleLobCategory;
  Barcode_EAN?: string;
  UPC?: string;
  Seri_Group: string;
  Normal_Price: number;
  Promotion_Price: number;
  Nominal_Diskon?: number;
  Remarks: string;
  Status: "Active" | "Promo" | "EOL";
}

export interface ComparisonItem {
  Compare_Group_ID: string;
  Kategori_Komparasi: string;
  Device_ID: string;
  SAP_Article?: string;
  Seri_Model_Varian: string;
  Segmen_Target: SegmenTarget;
  Harga_SRP_Normal: number;
  Harga_Promo_Cash: number;
  Upgrade_Delta_Cash: number;
  Kebutuhan_Utama_Tags: string;
  What_You_Gain_1: string;
  What_You_Gain_2: string;
  What_You_Gain_3: string;
  Layar_dan_Refresh_Rate: string;
  Chipset_dan_Apple_Intelligence: string;
  Sistem_Kamera_dan_Video: string;
  Baterai_dan_Konektivitas: string;
  Material_dan_Ketahanan: string;
  Best_For_Profile: string;
  Rekomendasi_Casing_Tier: string;
  Rekomendasi_Bundle_ID: string;
}

export interface LobDevice {
  LOB_ID: string;
  Kategori_LOB: "LOB iPhone" | "LOB iPad" | "LOB MacBook" | "LOB Apple Watch" | "LOB AirPods";
  Seri_atau_Lini: string;
  Model_Varian: string;
  Tahun_Rilis: string;
  Opsi_Storage: string;
  Layar_atau_Desain: string;
  Chipset_dan_Spec: string;
  Apple_Intelligence: string;
  Fitur_Utama: string;
  Baterai_dan_Port: string;
  Kamera_Sensor?: string;
  Port_dan_Koneksi?: string;
  Baterai?: string;
  Gap_vs_Seri_Baru_Toko: string;
  Rekomendasi_Upgrade_Terdekat: string;
}

export interface AccessoryItem {
  Acc_ID: string;
  SAP_Article: string;
  Barcode_EAN: string;
  Serial_Number?: string;              // Kolom B (3. Master Accessories: S/N)
  Kategori_Aksesoris:
    | AccessoryCategory5
    | "Screen & Lens Protector"
    | "Audio / AirPods"
    | "AppleCare+"
    | "Pencil & Keyboard"
    | (string & {}); // Tetap autocomplete namun aman untuk kategori baru dari Pricelist
  LOB_Target?: AppleLobCategory | "Universal";
  Tier_Casing: string;
  Merek: string;
  Nama_Produk: string;
  Varian?: string;                     // Kolom F (3. Master Accessories)
  Label_Best_Seller: "BEST SELLER" | "Regular";
  Tag_Value_Utama: string[];
  Kompatibilitas_Segmen: string;
  Harga_Normal: number;                // Kolom G
  Harga_Promo: number;                 // Kolom H
  Nominal_Diskon?: number;             // Kolom I
  Keterangan_Promo?: string;           // Kolom J
  Status_SKU?: string;                 // Kolom K
  Material_Proteksi: string;           // Kolom M
  Profil_Customer?: string;            // Kolom N
  Prioritas_Bundling?: string;         // Kolom O
}

export interface AccessoryArticle {
  sku: string;
  serialNumber?: string;
  brand: string;
  namaProduk: string;
  kategori: string;
  kompatibilitas: string;
  varian?: string;
  materialProteksi?: string;
  keteranganPromo?: string;
  hargaNormal: number;
  hargaAktif: number;
  nominalDiskon: number;
  tierHarga?: string;
  isBestSeller?: boolean;
  Label_Best_Seller?: string;
  labelBestSeller?: string;
  tagValue?: string;
}

export interface PricelistAccessoryRow {
  Brand: string;
  SAP_Article: string;
  Article_Mapemall?: string;
  SAP_Description: string;
  Category: string;
  Reference_SRP: number;
  Current_SRP_Cash: number;
  Repricing_Cash: number;
  Remarks: string;
}

export interface EssentialBundleItem {
  Bundle_ID: string;
  Kategori_Blok: AccessoryCategory5;
  Segmen_Target: SegmenTarget;
  LOB_Target: AppleLobCategory;
  SAP_Article: string;
  Merek: string;
  Nama_Item: string;
  Tier_Casing: string;
  Label_Best_Seller: "BEST SELLER" | "Regular";
  Tag_Value: string[];
  Harga_Cash: number;
  Alasan_Rekomendasi: string;
}

export interface QoalaTier {
  Tier_ID: string;
  Kode_Tier:
    | "KLABRONZE"
    | "KLASILVER"
    | "KLAGOLD"
    | "KLAEMERALD"
    | "KLADIAMOND"
    | "KLAPLATINUM"
    | "KLATITANIUM"
    | "KLAVVIP"
    | (string & {});
  Nama_Paket: string;
  Min_Harga: number;
  Max_Harga: number;
  Premi_12_Bln: number;
  Premi_18_Bln: number;
  Premi_24_Bln: number;
  SKU_12_Bln: string;
  SKU_18_Bln: string;
  SKU_24_Bln: string;
  Deductible: string;
  Cakupan: string;
}

export interface BankPromo {
  Bank_ID: string;
  Nama_Bank: string;
  Tenor_Tersedia: number[];
  Bunga_Pct: number;
  Min_Transaksi: number;
  Catatan_Promo: string;
}

export interface BnplProvider {
  BNPL_ID: string;
  Nama_Provider: string;
  Nama_Promo?: string;
  Benefit?: string;
  Tenor_Tersedia: number[];
  Bunga_Bulanan_Pct: number;
  Biaya_Admin: number;
  Biaya_Admin_Pct?: number;
  Admin_Type?: "PERCENT" | "FIXED";
  Min_DP_Pct: number;
  Min_Transaksi?: number;
  Nominal_Diskon?: number;
  Free_Cicilan?: string;
  Kode_Voucher?: string;
  Syarat_Ketentuan?: string;
  Status_Promo?: string;
}

export interface TradeInDevice {
  TradeIn_ID: string;
  Tipe_Device_Lama: string;
  Brand?: string;
  Kategori?: string;
  Storage?: string;
  Harga_Grade_A: number;
  Harga_Grade_B?: number;
  Harga_Grade_C?: number;
  Bonus_TopUp?: number;
}

export interface CartItem {
  id: string;
  sku: string;
  name: string;
  category: "Device" | "Accessory" | "Qoala" | "Manual" | "VAS";
  segmen?: SegmenTarget;
  brand?: string;
  bestSeller?: boolean;
  price: number;
  qty: number;
}

export type BatchStatus = "Hold" | "Finish" | "finished_etp" | "etp_completed";

export interface BatchPaymentConfig {
  selectedTradeInId: string;
  tradeInGrade: "A" | "B" | "C";
  tradeInBonus: number;
  tradeInManualPrice?: number;
  selectedBankId: string;
  manualBankDiscount: number;
  voucherAmount: number;
  mapclubPoints: number;
  paymentMethod: "FULL" | "CC_0" | "BNPL";
  tenor: number;
  selectedBnplId: string;
  selectedBnplProgramId?: string;
  splitDpCash: number;
  promoDisabled?: boolean;
}

export interface CartBatch {
  id: string;
  batchNumber: number;
  staffName: string;
  memberMapPhone: string;
  status: BatchStatus;
  items: CartItem[];
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  etpCompletedAt?: string;
  etpCheckedItemIds?: string[];
  etpNeedsResync?: boolean;
  version?: number;
  paymentConfig?: BatchPaymentConfig;
}

export interface BatchCartState {
  batches: CartBatch[];
  activeBatchId: string | null;
  nextBatchNumber: number;
}

export type SohItemType = "Device" | "Accessory";

export interface SohItem {
  sku: string;
  productName: string;
  category: string;
  itemType: SohItemType;
  brand?: string;
  lob?: string;
  onHandQty: number;
  unitPrice?: number;
  barcode?: string;
  upc?: string;
  serialNumber?: string;
  locations?: string[];
  updatedAt?: string;
}

export interface EffectiveSohItem extends SohItem {
  heldQty: number;
  heldByBatches: Array<{
    batchId: string;
    batchNumber: number;
    staffName: string;
    qty: number;
  }>;
  availableQty: number;
}

export interface SohDeductionLog {
  id: string;
  sku: string;
  productName: string;
  qty: number;
  action: "DEDUCT" | "RESTORE";
  batchId: string;
  batchNumber: number;
  staffName: string;
  memberMapPhone?: string;
  timestamp: string;
}

export type PromoScope = "Device" | "Accessory" | "VAS" | "Provider";

export type PromoKind = "PWP" | "DISCOUNT" | "CASHBACK" | "CICILAN_0" | "BUNDLE";

export interface ActivePromoRule {
  id: string;
  code: string;
  title: string;
  scope: PromoScope;
  promoType: PromoKind;
  targetLob?: string;
  targetSkus: string[];
  targetKeywords: string[];
  requiredWithDevice?: boolean;
  requiredDeviceSkus?: string[];
  discountType: "FIXED" | "PERCENT" | "PROMO_PRICE" | "FREE_GIFT";
  discountValue: number;
  minTransaction: number;
  providerName?: string;
  periodLabel: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
  isActive: boolean;
}

export interface DetectedPromoMatch {
  promo: ActivePromoRule;
  matchedSku?: string;
  matchedItemName?: string;
  discountAmount: number;
  reason: string;
}

export interface DailyOpsState {
  bodCompletedDate: string | null;
  bodStartedAt: string | null;
  bodStartedBy?: string;
  lastEodDate: string | null;
  lastEodAt: string | null;
}

export interface ActivityHistoryBatchSnapshot {
  batchNumber: number;
  staffName: string;
  status: BatchStatus;
  itemCount: number;
  subtotal: number;
  memberMapPhone: string;
  etpCompletedAt?: string;
}

export interface ActivityHistoryEntry {
  id: string;
  entryType?: "EOD" | "ETP_COMPLETED";
  dateKey: string;
  dayName: string;
  dateLabel: string;
  recordedAt: string;
  recordedTime: string;
  totalBatches: number;
  holdCount: number;
  finishCount: number;
  totalItemQty: number;
  totalRevenue: number;
  batchSnapshots: ActivityHistoryBatchSnapshot[];
}

export type StorageBackend =
  | "apps_script"
  | "disk"
  | "memory"
  | "sync_error";

export interface SohUploadReceipt {
  id: string;
  fingerprint: string;
  skuCount: number;
  totalQty: number;
  committedAt: string;
}

export interface SharedStoreOpsPayload {
  version: number;
  revisionEpoch?: string;
  batches: CartBatch[];
  nextBatchNumber: number;
  dailyOps: DailyOpsState;
  activityHistory: ActivityHistoryEntry[];
  sohItems: SohItem[];
  sohDeductionLogs: SohDeductionLog[];
  sohUploadReceipts?: SohUploadReceipt[];
  activePromos: ActivePromoRule[];
  staffPresets: string[];
  sohExplicitlyCleared?: boolean;
  promoExplicitlyCleared?: boolean;
  masterRevision?: number;
  updatedAt: string;
}

export interface MasterVasItem {
  sku: string;                   // 1. SKU / Article Code
  articleMapemall: string;       // 2. Article Mapemall
  provider: string;              // 3. Provider / Brand
  kategoriVas: string;           // 4. Kategori VAS
  namaLayananVas: string;        // 5. Nama Layanan VAS
  tipeLayananKuota: string;      // 6. Tipe Layanan & Kuota
  durasiTenor: string;           // 7. Durasi / Tenor Kontrak
  kompatibilitasDevice: string;  // 8. Kompatibilitas Device
  hargaNormal: number;           // 9. Harga Normal (SRP)
  hargaJualAktif: number;        // 10. Harga Jual Aktif
  nominalDiskon: number;         // 11. Nominal Diskon
  keteranganPromoBr: string;     // 12. Keterangan Promo & BR
  statusLayanan: string;         // 13. Status Layanan
  tierHargaVas: string;          // 14. Tier Harga VAS
  benefitCakupan: string;        // 15. Benefit & Cakupan Layanan
  rekomendasiBundling: string;   // 16. Rekomendasi Bundling Store
}

export interface PromoCcBnplTable {
  headers: string[];
  rows: string[][];
}
