import {normalizeCatalogQuarantine,type CatalogQuarantine} from "./catalogQuarantine";
import { QOALA_SEED, QoalaTierItem } from '@/data/seedData';
import type {
  AccessoryItem,
  AppleLobCategory,
  BankPromo,
  BnplProvider,
  LobDevice,
  MasterDevice,
  MasterVasItem,
  PromoCcBnplTable,
  QoalaTier,
  SegmenTarget,
  TradeInDevice,
} from '@/types/ascg';
import { normalizeAppleLob } from './deviceCatalogRules';
import { buildBnplProgramId, resolveBnplAdminMeta } from './bnplCascade';

export interface NormalizedAccessory {
  sku: string;
  brand: string;
  namaProduk: string;
  kategori: string;
  kompatibilitas: string;
  hargaNormal: number;
  hargaAktif: number;
  nominalDiskon: number;
  isBestSeller: boolean;
  tagValue: string;
  tierCasing: string;
}

function parseRupiahNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
  if (!val) return 0;
  let s = String(val)
    .trim()
    .replace(/rp|idr/gi, '')
    .replace(/\s+/g, '')
    .replace(/,-$/, '')
    .replace(/[.,]00$/, '');
  if (!s || s === '-' || s.startsWith('#')) return 0;
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) {
    s = s.replace(/,\d{1,2}$/, '').replace(/\./g, '');
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) {
    s = s.replace(/\.\d{1,2}$/, '').replace(/,/g, '');
  } else if (/^-?\d+([.,]\d{1,2})?$/.test(s)) {
    const parsedSimple = parseFloat(s.replace(',', '.'));
    return Number.isFinite(parsedSimple) ? Math.round(parsedSimple) : 0;
  }
  const cleaned = s.replace(/[^0-9]/g, '');
  return cleaned ? Number(cleaned) : 0;
}

const HEADER_JUNK_RE =
  /DIGIMAP\s+PRICE\s+LIST|PRICE\s+LIST|MASTER\s+DATABASE|PT\.?\s*MAP|SKEMA\s+PROTEKSI|RATA-RATA|TOTAL\s+PROMO|SKU\s*\/\s*ARTICLE\s*CODE|^SAP\s*ARTICLE$|^INFINITE\s+ARTICLE$|^SAPDESCRIPTION$|^METODE\s+PEMBAYARAN$|^KATEGORI\s+PAYMENT$|^TRADEIN\s+ID$|^PLAN\s+ID$|^PROMO\s+ID$|^#(ERROR|REF|N\/A|VALUE|DIV|NAME)/i;

export function isSpreadsheetHeaderText(text: string): boolean {
  const s = String(text || '').trim();
  if (!s || s === '0' || s.startsWith('#')) return true;
  if (HEADER_JUNK_RE.test(s)) return true;
  if (/^Update\s+\d{1,2}\s+\w+\s+\d{4}$/i.test(s)) return true;
  return false;
}

function pickField(row: Record<string, any>, keys: string[]): string {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return String(row[k]).trim();
    }
  }
  return '';
}

function detectDeviceLob(rawCat: string, model = ''): AppleLobCategory {
  const resolved = normalizeAppleLob(rawCat, model);
  if (resolved !== 'Other') return resolved;
  const u = `${rawCat} ${model}`.toUpperCase();
  if (u.includes('WATCH')) return 'Apple Watch';
  if (u.includes('MAC')) return 'MacBook';
  if (u.includes('IPAD')) return 'iPad';
  if (u.includes('AIRPODS')) return 'AirPods';
  return 'iPhone';
}

function detectDeviceSegmen(lob: AppleLobCategory, text: string): SegmenTarget {
  if (lob === 'Apple Watch' || lob === 'AirPods') return 'Ecosystem';
  const u = text.toUpperCase();
  if (u.includes('PRO') || u.includes('MAX') || u.includes('ULTRA') || u.includes('STUDIO')) {
    return 'Pro/Flagship';
  }
  return 'Base/Entry';
}

export function normalizeAccessories(
  masterAccessoriesRaw: Record<string, any>[] = [],
  priceListAccessoriesRaw: Record<string, any>[] = []
): NormalizedAccessory[] {
  const mapBySku = new Map<string, NormalizedAccessory>();

  // 1. Masukkan seluruh 4.200+ SKU dari PRICE LIST ACCESSORIES terlebih dahulu
  for (const row of priceListAccessoriesRaw) {
    const sku = pickField(row, ['sku', 'SAP Article', 'SAP_Article', 'Article Mapemall', 'SKU_Aksesoris', 'Article_Code']);
    const namaProduk = pickField(row, ['namaProduk', 'SAP Description', 'SAP_Description', 'Nama_Aksesoris', 'Nama_Produk']);
    if (!sku && !namaProduk) continue;

    const brand = pickField(row, ['brand', 'Brand', 'Merk']) || 'DIGIMAP ACC';
    const kategori = pickField(row, ['kategori', 'Category', 'Kategori']) || 'Accessories';
    const hargaNormal = parseRupiahNumber(
      row.hargaNormal ?? row['Reference SRP'] ?? row['Current SRP Cash'] ?? row.Harga_Normal ?? 0
    );
    const hargaAktif =
      parseRupiahNumber(
        row.hargaAktif ?? row['Repricing Cash'] ?? row['Current SRP Cash'] ?? row.Harga_Promo ?? 0
      ) || hargaNormal;

    const finalNormal = hargaNormal || hargaAktif;
    const explicitDiskon = parseRupiahNumber(
      row.nominalDiskon ?? row.Nominal_Diskon ?? row['Nominal Diskon']
    );
    const key = (sku || namaProduk).toUpperCase();
    mapBySku.set(key, {
      sku: sku || '-',
      brand,
      namaProduk: namaProduk || sku,
      kategori,
      kompatibilitas: pickField(row, ['kompatibilitas', 'Kompatibilitas', 'Compatibility']) || 'Universal / Cek Tipe',
      hargaNormal: finalNormal,
      hargaAktif,
      nominalDiskon: explicitDiskon > 0 ? explicitDiskon : Math.max(0, finalNormal - hargaAktif),
      isBestSeller: false,
      tagValue: '',
      tierCasing: '',
    });
  }

  // 2. Overlay metadata kurasi dari 3. Master Accessories (Best Seller, Tag Value, Tier, Kompatibilitas)
  for (const row of masterAccessoriesRaw) {
    const sku = pickField(row, ['sku', 'SAP Article', 'SAP_Article', 'SKU_Aksesoris', 'Article_Code', 'Acc_ID']);
    const namaProduk = pickField(row, ['namaProduk', 'Nama_Aksesoris', 'SAP Description', 'Nama_Produk']);
    if (!sku && !namaProduk) continue;

    const key = (sku || namaProduk).toUpperCase();
    const existing = mapBySku.get(key);

    const brand = pickField(row, ['brand', 'Brand', 'Merk']) || existing?.brand || 'APPLE / 3RD PARTY';
    const kategori = pickField(row, ['kategori', 'Kategori', 'Category']) || existing?.kategori || 'Accessories';
    const kompatibilitas =
      pickField(row, ['kompatibilitas', 'Kompatibilitas', 'Device_Kompatibel']) ||
      existing?.kompatibilitas ||
      'All Compatible Models';
    const hargaNormal =
      parseRupiahNumber(row.hargaNormal ?? row.Harga_Normal ?? row['Current SRP Cash']) ||
      existing?.hargaNormal ||
      0;
    const hargaAktif =
      parseRupiahNumber(row.hargaAktif ?? row.Harga_Promo ?? row['Repricing Cash'] ?? row['Current SRP Cash']) ||
      existing?.hargaAktif ||
      hargaNormal;
    const finalNormal = hargaNormal || hargaAktif;
    const explicitDiskon = parseRupiahNumber(
      row.nominalDiskon ?? row.Nominal_Diskon ?? row['Nominal Diskon']
    );

    const bestSellerRaw = pickField(row, ['isBestSeller', 'Label_Best_Seller', 'Best_Seller', 'Badge']);
    const isBestSeller =
      Boolean(row.isBestSeller === true) || /best|focus|wajib|top/i.test(bestSellerRaw);

    mapBySku.set(key, {
      sku: sku || existing?.sku || '-',
      brand,
      namaProduk: namaProduk || existing?.namaProduk || sku,
      kategori,
      kompatibilitas,
      hargaNormal: finalNormal,
      hargaAktif,
      nominalDiskon:
        explicitDiskon > 0
          ? explicitDiskon
          : Math.max(0, finalNormal - hargaAktif) || existing?.nominalDiskon || 0,
      isBestSeller,
      tagValue: pickField(row, ['tagValue', 'Tag_Value', 'Highlight_Value', 'Value']) || existing?.tagValue || '',
      tierCasing: pickField(row, ['tierCasing', 'Tier_Casing', 'Tier']) || existing?.tierCasing || '',
    });
  }

  return Array.from(mapBySku.values()).filter((item) => item.hargaAktif > 0);
}

export function normalizeQoala(qoalaRaw: Record<string, any>[] = []): QoalaTierItem[] {
  if (!Array.isArray(qoalaRaw) || qoalaRaw.length === 0) return QOALA_SEED;

  const parsed: QoalaTierItem[] = [];
  for (const row of qoalaRaw) {
    const rawCode = pickField(row, ['kodePaket', 'Kode_Paket', 'Paket_Qoala', 'Tier', 'SAP Article']).toUpperCase();
    const seedMatch = QOALA_SEED.find((s) => rawCode.includes(s.kodePaket));
    if (!seedMatch && !rawCode.startsWith('KLA')) continue;

    const p12 = parseRupiahNumber(row.premi12Bulan ?? row['12 Bulan'] ?? row.Premi_12_Bulan ?? row.Harga_12_Bulan);
    const p18 = parseRupiahNumber(row.premi18Bulan ?? row['18 Bulan'] ?? row.Premi_18_Bulan ?? row.Harga_18_Bulan);
    const p24 = parseRupiahNumber(row.premi24Bulan ?? row['24 Bulan'] ?? row.Premi_24_Bulan ?? row.Harga_24_Bulan);

    const base = seedMatch || QOALA_SEED[0];
    const premi12Bulan = p12 > 0 ? p12 : base.premi12Bulan;
    const premi18Bulan = p18 > 0 ? p18 : base.premi18Bulan;
    const premi24Bulan = p24 > 0 ? p24 : base.premi24Bulan;

    parsed.push({
      kodePaket: seedMatch ? seedMatch.kodePaket : rawCode,
      namaTier: seedMatch ? seedMatch.namaTier : pickField(row, ['namaTier', 'Range_Harga']) || rawCode,
      minHarga: parseRupiahNumber(row.minHarga ?? row.Min_Harga) || base.minHarga,
      maxHarga: parseRupiahNumber(row.maxHarga ?? row.Max_Harga) || base.maxHarga,
      premi12Bulan,
      premi18Bulan,
      premi24Bulan,
      srp24Bulan: Math.round(premi24Bulan * 1.25),
    });
  }

  return parsed.length >= 8 ? parsed : QOALA_SEED;
}

export function normalizeDeviceRows(rawRows: unknown): MasterDevice[] {
  if (!Array.isArray(rawRows)) return [];
  const out: MasterDevice[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const sku = pickField(r, ['SAP_Article', 'SKU / Article Code', 'SAP Article', 'SKU', 'sku']);
    const model = pickField(r, ['Model_Varian', 'Nama Produk Lengkap', 'SAPDescription', 'SAP Description', 'Model', 'fullName']);
    if (!sku || !model || isSpreadsheetHeaderText(sku) || isSpreadsheetHeaderText(model)) return;

    const normal = parseRupiahNumber(
      r.MSRP_Normal ??
        r['Harga Normal (SRP)'] ??
        r['Current SRP Cash'] ??
        r['Normal Price'] ??
        r.SRP ??
        r.srp
    );
    const explicitDiskon = parseRupiahNumber(
      r.Nominal_Diskon ?? r['Nominal Diskon'] ?? r.nominalDiskon
    );
    const rawPromo = parseRupiahNumber(
      r.Harga_SRP_Promo ??
        r['Harga Jual Aktif'] ??
        r['Harga Promo'] ??
        r['Promotion Price'] ??
        r['Repricing Cash'] ??
        r.Promo ??
        r.promoPrice
    );
    const promo =
      rawPromo > 0
        ? rawPromo
        : explicitDiskon > 0 && normal > explicitDiskon
        ? normal - explicitDiskon
        : normal;
    if (normal <= 0 && promo <= 0) return;

    const lob = detectDeviceLob(pickField(r, ['Kategori', 'Kategori / LOB', 'Category', 'LOB']), model);
    const segmenRaw = pickField(r, ['Segmen_Target', 'Segmen']);
    const segmen: SegmenTarget =
      segmenRaw === 'Base/Entry' || segmenRaw === 'Pro/Flagship' || segmenRaw === 'Ecosystem'
        ? segmenRaw
        : detectDeviceSegmen(lob, model);

    out.push({
      Device_ID: pickField(r, ['Device_ID', 'id']) || `DEV-${idx + 1}`,
      SAP_Article: sku,
      Barcode_EAN: pickField(r, ['Barcode_EAN', 'Clean SKU / MPN', 'UPC']) || sku,
      UPC: pickField(r, ['UPC', 'S/N / UPC', 'EAN', 'Barcode_EAN']) || undefined,
      Kategori: lob,
      Seri_Keluarga: pickField(r, ['Seri_Keluarga', 'Model Series']) || model,
      Model_Varian: model,
      Segmen_Target: segmen,
      Storage: pickField(r, ['Storage', 'Kapasitas / Ukuran']) || '-',
      Warna: pickField(r, ['Warna', 'Warna / Finish']) || undefined,
      MSRP_Normal: normal || promo,
      Harga_SRP_Promo: promo,
      Nominal_Diskon: explicitDiskon > 0 ? explicitDiskon : Math.max(0, (normal || promo) - promo),
      Periode_Promo: pickField(r, ['Periode_Promo', 'Periode & Kode Promo']) || undefined,
      Status_SKU: pickField(r, ['Status_SKU', 'Status SKU']) || 'Active',
      Tahun_Rilis: pickField(r, ['Tahun_Rilis']) || undefined,
      Casing_Compatibility_Tier: pickField(r, ['Casing_Compatibility_Tier']) || (segmen === 'Pro/Flagship' ? 'Pro Series' : 'Base Series'),
      Layar_Refresh_Rate: pickField(r, ['Layar_Refresh_Rate', 'Layar & Refresh Rate']) || '-',
      Chipset_AI: pickField(r, ['Chipset_AI']) || '-',
      Kamera_Utama: pickField(r, ['Kamera_Utama']) || '-',
      Baterai_Port: pickField(r, ['Baterai_Port']) || '-',
      Material: pickField(r, ['Material']) || '-',
      Key_Selling_Points: pickField(r, ['Key_Selling_Points']) || undefined,
      Rekomendasi_Bundling: pickField(r, ['Rekomendasi_Bundling']) || undefined,
      Remarks: pickField(r, ['Remarks']) || undefined,
    });
  });
  return out;
}

export function normalizeAccessoryRows(rawRows: unknown): AccessoryItem[] {
  if (!Array.isArray(rawRows)) return [];
  const out: AccessoryItem[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const sku = pickField(r, ['SAP_Article', 'SKU / Article Code', 'SAP Article', 'SKU', 'sku']);
    const nama = pickField(r, ['Nama_Produk', 'Nama Produk Lengkap', 'SAPDescription', 'SAP Description', 'namaProduk', 'fullName']);
    if (!sku || !nama || isSpreadsheetHeaderText(sku) || isSpreadsheetHeaderText(nama)) return;

    const normal = parseRupiahNumber(r.Harga_Normal ?? r['Harga Normal (SRP)'] ?? r.MSRP ?? r['Reference SRP'] ?? r.hargaNormal ?? r.SRP ?? r.srp);
    const promo = parseRupiahNumber(r.Harga_Promo ?? r['Harga Jual Aktif'] ?? r['Harga Jual Promo'] ?? r['Repricing Cash'] ?? r.hargaAktif ?? r.Promo ?? r.promoPrice) || normal;
    if (normal <= 0 && promo <= 0) return;

    const merek = pickField(r, ['Merek', 'Brand / Merek', 'Brand', 'brand']) || 'APPLE';
    const kat = pickField(r, ['Kategori_Aksesoris', 'Kategori Aksesoris', 'Category', 'kategori', 'category']) || 'Casing';
    const bestRaw = pickField(r, ['Label_Best_Seller', 'Badge', 'labelBestSeller']).toUpperCase();
    const isBest = Boolean(r.isBestSeller === true) || bestRaw.includes('BEST');

    const tagValueRaw = r.Tag_Value_Utama;
    const tags = Array.isArray(tagValueRaw)
      ? tagValueRaw.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [kat, merek].filter(Boolean);

    const explicitDiskon = parseRupiahNumber(
      r.Nominal_Diskon ?? r['Nominal Diskon'] ?? r.nominalDiskon
    );

    out.push({
      Acc_ID: pickField(r, ['Acc_ID', 'id']) || `ACC-${idx + 1}`,
      SAP_Article: sku,
      Barcode_EAN: pickField(r, ['Barcode_EAN', 'UPC']) || sku,
      Serial_Number: pickField(r, ['Serial_Number', 'S/N', 'Serial Number', 'SN']) || undefined,
      Kategori_Aksesoris: kat,
      LOB_Target: (pickField(r, ['LOB_Target']) as AccessoryItem['LOB_Target']) || 'iPhone',
      Tier_Casing: pickField(r, ['Tier_Casing', 'Tier Harga', 'tierHarga']) || 'Mid Protection Tier',
      Merek: merek,
      Nama_Produk: nama,
      Varian: pickField(r, ['Varian', 'Varian / Spesifikasi']) || undefined,
      Label_Best_Seller: isBest ? 'BEST SELLER' : 'Regular',
      Tag_Value_Utama: tags,
      Kompatibilitas_Segmen: pickField(r, ['Kompatibilitas_Segmen', 'Kompatibilitas Device', 'kompatibilitas']) || 'Universal Apple',
      Harga_Normal: normal || promo,
      Harga_Promo: promo,
      Nominal_Diskon: explicitDiskon > 0 ? explicitDiskon : Math.max(0, (normal || promo) - promo),
      Keterangan_Promo: pickField(r, ['Keterangan_Promo', 'Keterangan Promo']) || undefined,
      Status_SKU: pickField(r, ['Status_SKU', 'Status SKU']) || 'Active',
      Material_Proteksi: pickField(r, ['Material_Proteksi', 'Material & Fitur Utama']) || '-',
      ...(pickField(r, ['Profil_Customer', 'Profil Customer'])
        ? { Profil_Customer: pickField(r, ['Profil_Customer', 'Profil Customer']) }
        : {}),
      ...(pickField(r, ['Prioritas_Bundling', 'Prioritas Bundling'])
        ? { Prioritas_Bundling: pickField(r, ['Prioritas_Bundling', 'Prioritas Bundling']) }
        : {}),
    });
  });
  return out;
}

export function normalizeBankPromoRows(rawRows: unknown): BankPromo[] {
  if (!Array.isArray(rawRows)) return [];
  const out: BankPromo[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const nama = pickField(r, ['Nama_Bank', 'Provider Partner', 'Bank', 'Provider', 'Nama Bank / Provider']);
    if (!nama || isSpreadsheetHeaderText(nama) || /PARTNER FINANSIAL|KATEGORI PAYMENT/i.test(nama)) return;
    const rawTenor = r.Tenor_Tersedia ?? r['Tenor Bulan'] ?? r.Tenor ?? r.Tenor_Bulan;
    const tenors = Array.isArray(rawTenor)
      ? rawTenor.map((n: unknown) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
      : (String(rawTenor || '3, 6, 12, 24').match(/\d+/g) || ['3', '6', '12', '24']).map(Number);

    const cashback = parseRupiahNumber(r.Nominal_Diskon ?? r.Cashback ?? r['Diskon Cashback Nominal'] ?? 0);

    out.push({
      Bank_ID: pickField(r, ['Bank_ID', 'Promo_ID', 'Promo ID', 'ID']) || `BNK-${idx + 1}`,
      Nama_Bank: nama,
      Tenor_Tersedia: tenors.length > 0 ? tenors : [3, 6, 12, 24],
      Bunga_Pct: parseFloat(String(r.Bunga_Pct ?? r['Suku Bunga Pct'] ?? 0).replace(/[^0-9.]/g, '')) || 0,
      Min_Transaksi: parseRupiahNumber(r.Min_Transaksi ?? r.Minimum_Transaksi ?? r['Min Transaksi']) || 0,
      Catatan_Promo: pickField(r, ['Catatan_Promo', 'Benefit', 'Promo', 'Syarat_Ketentuan']) || 'Cicilan 0%',
      ...(cashback > 0 ? { Nominal_Diskon: cashback, Cashback: cashback } : {}),
      ...(pickField(r, ['Kode_Voucher', 'Kode Voucher']) ? { Kode_Voucher: pickField(r, ['Kode_Voucher', 'Kode Voucher']) } : {}),
    } as BankPromo);
  });
  return out;
}

export function normalizeBnplRows(rawRows: unknown): BnplProvider[] {
  if (!Array.isArray(rawRows)) return [];
  const out: BnplProvider[] = [];
  const usedIds = new Set<string>();
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const nama = pickField(r, ['Nama_Provider', 'Provider Partner', 'Provider', 'Nama Bank / Provider']);
    if (!nama || isSpreadsheetHeaderText(nama) || /PARTNER FINANSIAL|KATEGORI PAYMENT/i.test(nama)) return;
    const rawTenor = r.Tenor_Tersedia ?? r['Tenor Bulan'] ?? r.Tenor ?? r.Tenor_Bulan;
    const tenors = Array.isArray(rawTenor)
      ? rawTenor.map((n: unknown) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
      : (String(rawTenor || '3, 6, 12').match(/\d+/g) || ['3', '6', '12']).map(Number);

    const namaPromo = pickField(r, [
      'Nama_Promo',
      'Benefit',
      'Nama Program',
      'Program Promo',
      'Benefit / Promo',
      'Benefit / Program Promo',
    ]);
    const rawBunga = r.Bunga_Bulanan_Pct ?? r.Bunga_Persen ?? r['Suku Bunga Pct'];
    const bungaPct =
      rawBunga !== undefined && rawBunga !== null && String(rawBunga).trim() !== ''
        ? parseFloat(String(rawBunga).replace(/[^0-9.]/g, '')) || 0
        : /0%|TRIPLE\s*0|DOUBLE\s*0/i.test(namaPromo)
        ? 0
        : 1.99;
    const minTransaksi = parseRupiahNumber(
      r.Min_Transaksi ?? r.Minimum_Transaksi ?? r['Min Transaksi'] ?? 0
    );
    const nominalDiskon = parseRupiahNumber(
      r.Nominal_Diskon ?? r.Cashback ?? r['Diskon Cashback Nominal'] ?? r['Promo Cashback'] ?? 0
    );
    const freeCicilan = pickField(r, ['Free_Cicilan', 'Free Cicilan', 'Bebas Cicilan']);
    const kodeVoucher = pickField(r, ['Kode_Voucher', 'Kode Voucher']);
    const syarat = pickField(r, ['Syarat_Ketentuan', 'Syarat Ketentuan', 'Syarat & Ketentuan']);
    const statusPromo = pickField(r, ['Status_Promo', 'Kuota Status', 'Status Promo', 'Status']);

    const adminMeta = resolveBnplAdminMeta(r);
    const parsedAdminPct = adminMeta.adminPercent;
    const flatAdmin = adminMeta.adminFlat;

    const rawExistingId = pickField(r, ['BNPL_ID', 'Provider_ID', 'Bnpl_ID']);
    const isPromoNameCollision =
      !rawExistingId ||
      rawExistingId.toUpperCase() === nama.toUpperCase() ||
      (namaPromo && rawExistingId.toUpperCase() === namaPromo.toUpperCase()) ||
      usedIds.has(rawExistingId);

    let resolvedId = isPromoNameCollision
      ? buildBnplProgramId({
          provider: nama,
          programName: namaPromo || 'Reguler',
          tenors: tenors.length > 0 ? tenors : [3, 6, 12],
          adminFee: flatAdmin,
          adminPct: parsedAdminPct,
          rowIndex: idx,
        })
      : rawExistingId;
    if (usedIds.has(resolvedId)) {
      resolvedId = `${resolvedId}-${idx + 1}`;
    }
    usedIds.add(resolvedId);

    out.push({
      BNPL_ID: resolvedId,
      Nama_Provider: nama,
      ...(namaPromo ? { Nama_Promo: namaPromo, Benefit: namaPromo } : {}),
      Tenor_Tersedia: tenors.length > 0 ? tenors : [3, 6, 12],
      Bunga_Bulanan_Pct: bungaPct,
      Biaya_Admin: flatAdmin,
      ...(parsedAdminPct > 0 ? { Biaya_Admin_Pct: parsedAdminPct } : {}),
      ...(adminMeta.adminType !== 'FREE' ? { Admin_Type: adminMeta.adminType } : {}),
      Min_DP_Pct: Number(r.Min_DP_Pct ?? 0) || 0,
      ...(minTransaksi > 0 ? { Min_Transaksi: minTransaksi } : {}),
      ...(nominalDiskon > 0 ? { Nominal_Diskon: nominalDiskon } : {}),
      ...(freeCicilan && freeCicilan !== '-' ? { Free_Cicilan: freeCicilan } : {}),
      ...(kodeVoucher && kodeVoucher !== '-' ? { Kode_Voucher: kodeVoucher } : {}),
      ...(syarat && syarat !== '-' ? { Syarat_Ketentuan: syarat } : {}),
      ...(statusPromo && statusPromo !== '-' ? { Status_Promo: statusPromo } : {}),
    });
  });
  return out;
}

export function normalizeTradeInRows(rawRows: unknown): TradeInDevice[] {
  if (!Array.isArray(rawRows)) return [];
  const out: TradeInDevice[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const model = pickField(r, [
      'Tipe_Device_Lama',
      'Brand Tipe Lama',
      'Produk/Model',
      'Produk',
      'Model_Varian',
      'Model',
      'Tipe Device / Model',
    ]);
    if (!model || isSpreadsheetHeaderText(model) || /TIPE SMARTPHONE/i.test(model)) return;
    const hargaA = parseRupiahNumber(
      r.Harga_Grade_A ?? r['Estimasi Harga Grade A'] ?? r['Harga Grade A'] ?? r.Harga_TradeIn ?? r.Estimasi_Harga ?? r.Harga
    );
    if (hargaA <= 0) return;

    const hargaB = parseRupiahNumber(
      r.Harga_Grade_B ?? r['Estimasi Harga Grade B'] ?? r['Harga Grade B']
    );
    const hargaC = parseRupiahNumber(
      r.Harga_Grade_C ?? r['Estimasi Harga Grade C'] ?? r['Harga Grade C']
    );
    const brand = pickField(r, ['Brand', 'Merek']);
    const kategori = pickField(r, ['Kategori', 'Kategori Device']);
    const storage = pickField(r, ['Storage', 'Penyimpanan', 'Kapasitas']);

    out.push({
      TradeIn_ID: pickField(r, ['TradeIn_ID', 'TradeIn ID', 'SKU/ID', 'SKU', 'Device_ID', 'ID']) || `TI-${idx + 1}`,
      Tipe_Device_Lama: model,
      ...(brand ? { Brand: brand } : {}),
      ...(kategori ? { Kategori: kategori } : {}),
      ...(storage ? { Storage: storage } : {}),
      Harga_Grade_A: hargaA,
      ...(hargaB > 0 ? { Harga_Grade_B: hargaB } : {}),
      ...(hargaC > 0 ? { Harga_Grade_C: hargaC } : {}),
    });
  });
  return out;
}

export function inferVasCategoryAndDuration(params: {
  sku?: string;
  nama?: string;
  provider?: string;
  explicitKategori?: string;
  explicitDurasi?: string;
}): { kategoriVas: string; durasiTenor: string } {
  const sku = String(params.sku || '').trim();
  const nama = String(params.nama || '').trim();
  const provider = String(params.provider || '').trim();
  const explicitKategori = String(params.explicitKategori || '').trim();
  const explicitDurasi = String(params.explicitDurasi || '').trim();
  const combined = `${sku} ${nama} ${provider}`;

  let kategoriVas =
    explicitKategori && explicitKategori !== '-' ? explicitKategori : '';
  if (!kategoriVas) {
    if (
      /proteksi|qoala|\bKLA(?:BRONZE|SILVER|GOLD|EMERALD|DIAMOND|PLATINUM|TITANIUM|VVIP|ELITE|DUO|ACCY)/i.test(
        combined
      ) ||
      /^KLA/i.test(sku)
    ) {
      kategoriVas = 'Proteksi Gadget';
    } else if (
      /netflix|spotify|halo\+?|platinum|telkomsel|tsel|indosat|im3|xl\b|smartfren|kuota|data|pascabayar|operator|apple\s*one|icloud/i.test(
        combined
      )
    ) {
      kategoriVas = 'Paket Operator';
    } else {
      kategoriVas = 'VAS';
    }
  }

  let durasiTenor =
    explicitDurasi && explicitDurasi !== '-' ? explicitDurasi : '';
  if (!durasiTenor) {
    const parenMatch = `${sku} ${nama}`.match(/\(\s*(6|12|18|24|36)\s*(?:-|\/|\)|bln|bulan|m)/i);
    const unitMatch = `${nama} ${sku}`.match(
      /(?:^|[^0-9])(1|3|6|12|18|24|36)\s*(?:bln|bulan|months?|mon|mo|m)\b/i
    );
    const compactMatch = `${nama} ${sku}`.match(/\b(6|12|18|24|36)(?:bln|m)\b/i);
    const yearMatch = `${nama} ${sku}`.match(/\b(1|2|3)\s*(?:thn|tahun|yrs?|years?)\b/i);
    if (parenMatch) {
      durasiTenor = `${parenMatch[1]} Bulan`;
    } else if (unitMatch) {
      durasiTenor = `${unitMatch[1]} Bulan`;
    } else if (compactMatch) {
      durasiTenor = `${compactMatch[1]} Bulan`;
    } else if (yearMatch) {
      durasiTenor = `${Number(yearMatch[1]) * 12} Bulan`;
    } else {
      durasiTenor = '-';
    }
  }

  return { kategoriVas, durasiTenor };
}

export function normalizeMasterVasRows(rawRows: unknown): MasterVasItem[] {
  if (!Array.isArray(rawRows)) return [];
  const out: MasterVasItem[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const sku = pickField(r, [
      'sku',
      'SKU / Article Code',
      'SKU_Article_Code',
      'SAP Article',
      'SAP_Article',
      'SKU',
      'Article Code',
    ]);
    const nama = pickField(r, [
      'namaLayananVas',
      'Nama Layanan VAS',
      'Nama_Layanan_VAS',
      'SAP Description',
      'SAPDescription',
      'Nama Produk',
      'namaProduk',
      'Nama Layanan',
    ]);
    if ((!sku && !nama) || isSpreadsheetHeaderText(sku) || isSpreadsheetHeaderText(nama)) return;
    const normal = parseRupiahNumber(
      r.hargaNormal ??
        r.Harga_Normal_SRP ??
        r['Harga Normal (SRP)'] ??
        r['Reference SRP'] ??
        r['Normal Price'] ??
        r.SRP
    );
    const aktif =
      parseRupiahNumber(
        r.hargaJualAktif ??
          r.Harga_Jual_Aktif ??
          r['Harga Jual Aktif'] ??
          r['Repricing Cash'] ??
          r['Current SRP Cash'] ??
          r['Promotion Price'] ??
          r['Harga Jual']
      ) || normal;
    if (normal <= 0 && aktif <= 0) return;

    const finalNormal = normal || aktif;
    const finalAktif = aktif || normal;
    const diskon =
      parseRupiahNumber(r.nominalDiskon ?? r.Nominal_Diskon ?? r['Nominal Diskon']) ||
      Math.max(0, finalNormal - finalAktif);
    const provider =
      pickField(r, ['provider', 'Provider / Brand', 'Provider_Brand', 'Brand', 'Provider']) || '-';
    const explicitKategori = pickField(r, ['kategoriVas', 'Kategori VAS', 'Kategori_VAS', 'Kategori']);
    const explicitDurasi = pickField(r, [
      'durasiTenor',
      'Durasi / Tenor Kontrak',
      'Durasi_Tenor_Kontrak',
      'Durasi',
      'Tenor',
    ]);
    const { kategoriVas, durasiTenor } = inferVasCategoryAndDuration({
      sku,
      nama,
      provider,
      explicitKategori,
      explicitDurasi,
    });

    out.push({
      sku: sku || `VAS-${idx + 1}`,
      articleMapemall:
        pickField(r, ['articleMapemall', 'Article Mapemall', 'Article_Mapemall']) || sku || '-',
      provider,
      kategoriVas,
      namaLayananVas: nama || sku,
      tipeLayananKuota:
        pickField(r, ['tipeLayananKuota', 'Tipe Layanan & Kuota', 'Tipe_Layanan_Kuota']) || '-',
      durasiTenor,
      kompatibilitasDevice:
        pickField(r, ['kompatibilitasDevice', 'Kompatibilitas Device', 'Kompatibilitas_Device']) ||
        'Universal Apple',
      hargaNormal: finalNormal,
      hargaJualAktif: finalAktif,
      nominalDiskon: diskon,
      keteranganPromoBr:
        pickField(r, ['keteranganPromoBr', 'Keterangan Promo & BR', 'Keterangan_Promo_BR', 'Remarks']) || '-',
      statusLayanan:
        pickField(r, ['statusLayanan', 'Status Layanan', 'Status_Layanan', 'Status']) || 'Active',
      tierHargaVas: pickField(r, ['tierHargaVas', 'Tier Harga VAS', 'Tier_Harga_VAS']) || '-',
      benefitCakupan:
        pickField(r, ['benefitCakupan', 'Benefit & Cakupan Layanan', 'Benefit_Cakupan_Layanan']) || '-',
      rekomendasiBundling:
        pickField(r, ['rekomendasiBundling', 'Rekomendasi Bundling Store', 'Rekomendasi_Bundling_Store']) ||
        '-',
    });
  });
  return out;
}

export function normalizeLobDeviceRows(rawRows: unknown): LobDevice[] {
  if (!Array.isArray(rawRows)) return [];
  const validLobs = new Set<LobDevice['Kategori_LOB']>([
    'LOB iPhone',
    'LOB iPad',
    'LOB MacBook',
    'LOB Apple Watch',
    'LOB AirPods',
  ]);
  const out: LobDevice[] = [];
  rawRows.forEach((r: any, idx: number) => {
    if (!r || typeof r !== 'object') return;
    const model = pickField(r, ['Model_Varian', 'Model Varian', 'model']);
    if (!model || isSpreadsheetHeaderText(model)) return;
    const rawCat = pickField(r, ['Kategori_LOB', 'Kategori LOB', 'kategori']) as LobDevice['Kategori_LOB'];
    const kategoriLob: LobDevice['Kategori_LOB'] = validLobs.has(rawCat)
      ? rawCat
      : /ipad/i.test(model)
      ? 'LOB iPad'
      : /mac/i.test(model)
      ? 'LOB MacBook'
      : /watch/i.test(model)
      ? 'LOB Apple Watch'
      : /airpods/i.test(model)
      ? 'LOB AirPods'
      : 'LOB iPhone';

    out.push({
      LOB_ID: pickField(r, ['LOB_ID', 'LOB ID']) || `LOB-LEG-${idx + 1}`,
      Kategori_LOB: kategoriLob,
      Seri_atau_Lini: pickField(r, ['Seri_atau_Lini', 'Seri Generasi', 'Lini']),
      Model_Varian: model,
      Tahun_Rilis: pickField(r, ['Tahun_Rilis', 'Tahun Rilis']),
      Opsi_Storage: pickField(r, ['Opsi_Storage', 'Opsi Storage']),
      Layar_atau_Desain: pickField(r, ['Layar_atau_Desain', 'Layar dan Refresh Rate']),
      Chipset_dan_Spec: pickField(r, ['Chipset_dan_Spec', 'Chipset dan RAM']),
      Apple_Intelligence: pickField(r, ['Apple_Intelligence', 'Apple Intelligence']),
      Fitur_Utama: pickField(r, ['Fitur_Utama', 'Fitur Utama']),
      Baterai_dan_Port: pickField(r, ['Baterai_dan_Port', 'Baterai dan Port']),
      ...(pickField(r, ['Kamera_Sensor']) ? { Kamera_Sensor: pickField(r, ['Kamera_Sensor']) } : {}),
      ...(pickField(r, ['Port_dan_Koneksi']) ? { Port_dan_Koneksi: pickField(r, ['Port_dan_Koneksi']) } : {}),
      ...(pickField(r, ['Baterai']) ? { Baterai: pickField(r, ['Baterai']) } : {}),
      Gap_vs_Seri_Baru_Toko: pickField(r, ['Gap_vs_Seri_Baru_Toko', 'Gap vs Seri Baru Toko']),
      Rekomendasi_Upgrade_Terdekat: pickField(r, ['Rekomendasi_Upgrade_Terdekat', 'Rekomendasi Upgrade Terdekat']),
    });
  });
  return out;
}

export function normalizeMasterBundle(raw: unknown): {
  catalogQuarantine?:CatalogQuarantine;
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  masterVas: MasterVasItem[];
  ccBnplTable?: PromoCcBnplTable;
  produkFokus: string[];
  qoalaTiers: QoalaTier[];
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
  tradeInDevices: TradeInDevice[];
  lobDevices: LobDevice[];
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawTable = obj.ccBnplTable as PromoCcBnplTable | undefined;
  const validCcBnpl =
    rawTable && Array.isArray(rawTable.headers) && Array.isArray(rawTable.rows)
      ? {
          headers: rawTable.headers.map((h) => String(h ?? '')),
          rows: rawTable.rows.map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? '')) : [])),
        }
      : undefined;
  const produkFokus = Array.isArray(obj.produkFokus)
    ? obj.produkFokus.map((x) => String(x ?? '').trim()).filter(Boolean)
    : [];

  const catalogQuarantine=normalizeCatalogQuarantine(obj.catalogQuarantine);
  return {
    ...(catalogQuarantine?{catalogQuarantine}:{}),
    devices: normalizeDeviceRows(obj.devices),
    accessories: normalizeAccessoryRows(obj.accessories),
    masterVas: normalizeMasterVasRows(obj.masterVas),
    ...(validCcBnpl ? { ccBnplTable: validCcBnpl } : {}),
    produkFokus,
    qoalaTiers: Array.isArray(obj.qoalaTiers) ? (obj.qoalaTiers as QoalaTier[]) : [],
    bankPromos: normalizeBankPromoRows(obj.bankPromos),
    bnplProviders: normalizeBnplRows(obj.bnplProviders),
    tradeInDevices: normalizeTradeInRows(obj.tradeInDevices),
    lobDevices: normalizeLobDeviceRows(obj.lobDevices),
  };
}
