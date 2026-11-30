import { QOALA_SEED, QoalaTierItem } from '@/data/seedData';

export interface NormalizedAccessory {
  sku: string;
  brand: string;
  namaProduk: string;
  kategori: string;
  kompatibilitas: string;
  hargaNormal: number;
  hargaAktif: number;
  isBestSeller: boolean;
  tagValue: string;
  tierCasing: string;
}

function parseRupiahNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9]/g, '');
  return cleaned ? Number(cleaned) : 0;
}

function pickField(row: Record<string, any>, keys: string[]): string {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return String(row[k]).trim();
    }
  }
  return '';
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

    const key = (sku || namaProduk).toUpperCase();
    mapBySku.set(key, {
      sku: sku || '-',
      brand,
      namaProduk: namaProduk || sku,
      kategori,
      kompatibilitas: pickField(row, ['kompatibilitas', 'Kompatibilitas', 'Compatibility']) || 'Universal / Cek Tipe',
      hargaNormal: hargaNormal || hargaAktif,
      hargaAktif,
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

    const bestSellerRaw = pickField(row, ['isBestSeller', 'Label_Best_Seller', 'Best_Seller', 'Badge']);
    const isBestSeller =
      Boolean(row.isBestSeller === true) || /best|focus|wajib|top/i.test(bestSellerRaw);

    mapBySku.set(key, {
      sku: sku || existing?.sku || '-',
      brand,
      namaProduk: namaProduk || existing?.namaProduk || sku,
      kategori,
      kompatibilitas,
      hargaNormal: hargaNormal || hargaAktif,
      hargaAktif,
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
