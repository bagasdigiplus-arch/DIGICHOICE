import type { ActivePromoRule } from "@/types/ascg";
import { normalizeSkuKey } from "./storeOperations";

export interface PromoCatalogDevice {
  SKU: string;
  LOB?: string;
  Model: string;
  Storage?: string;
  SRP?: number;
  Promo?: number;
}

export interface PromoCatalogAccessory {
  SKU: string;
  Merk?: string;
  Tier?: string;
  Nama_Produk: string;
  SRP?: number;
  Promo?: number;
}

export interface ResolvedPromoUnitRow {
  key: string;
  sku: string;
  itemType: "Device" | "Accessory";
  productName: string;
  categoryLabel: string;
  unitPrice: number;
  isFallback: boolean;
}

function formatDeviceFullName(d: PromoCatalogDevice): string {
  const model = String(d.Model || d.SKU || "Produk Apple").trim();
  const storage = String(d.Storage || "").trim();
  if (
    storage &&
    storage !== "-" &&
    !model.toLowerCase().includes(storage.toLowerCase())
  ) {
    return `${model} (${storage})`;
  }
  return model;
}

function pickMasterPrice(srp?: number, promo?: number): number {
  const srpNum = Number(srp || 0);
  if (Number.isFinite(srpNum) && srpNum > 0) return srpNum;
  const promoNum = Number(promo || 0);
  if (Number.isFinite(promoNum) && promoNum > 0) return promoNum;
  return 0;
}

function cleanAccessoryBrand(a: PromoCatalogAccessory): string {
  const merk = String(a.Merk || "").trim();
  if (merk && merk !== "-") return merk;
  const tier = String(a.Tier || "").trim();
  if (tier && tier !== "-") return tier;
  return "Aksesoris";
}

function cleanDeviceLob(d: PromoCatalogDevice, fallbackLob?: string): string {
  const lob = String(d.LOB || "").trim();
  if (lob && lob !== "-") return lob;
  const fb = String(fallbackLob || "").trim();
  if (fb && fb !== "-" && fb.toUpperCase() !== "UNIVERSAL") return fb;
  return "Device";
}

/**
 * Resolves a Device or Accessory promo rule's targetSkus and targetKeywords
 * into structured unit rows enriched with master catalog name, LOB/Merk, and SRP.
 * Never attaches store location codes (e.g., L001, L002).
 */
export function resolvePromoUnitDetails(
  rule: Pick<
    ActivePromoRule,
    "id" | "scope" | "targetLob" | "targetSkus" | "targetKeywords" | "providerName"
  >,
  catalog: {
    devices?: PromoCatalogDevice[];
    accessories?: PromoCatalogAccessory[];
  }
): ResolvedPromoUnitRow[] {
  const isAccessoryScope = rule.scope === "Accessory";
  const itemType: "Device" | "Accessory" = isAccessoryScope ? "Accessory" : "Device";

  const devices = Array.isArray(catalog.devices) ? catalog.devices : [];
  const accessories = Array.isArray(catalog.accessories) ? catalog.accessories : [];

  const deviceBySku = new Map<string, PromoCatalogDevice>();
  for (const d of devices) {
    const norm = normalizeSkuKey(String(d?.SKU || ""));
    if (norm && !deviceBySku.has(norm)) {
      deviceBySku.set(norm, d);
    }
  }

  const accBySku = new Map<string, PromoCatalogAccessory>();
  for (const a of accessories) {
    const norm = normalizeSkuKey(String(a?.SKU || ""));
    if (norm && !accBySku.has(norm)) {
      accBySku.set(norm, a);
    }
  }

  const rows: ResolvedPromoUnitRow[] = [];
  const seenSkus = new Set<string>();
  const rawSkus = Array.isArray(rule.targetSkus) ? rule.targetSkus : [];
  const rawKeywords = Array.isArray(rule.targetKeywords) ? rule.targetKeywords : [];

  rawSkus.forEach((rawSku, idx) => {
    const displaySku = String(rawSku || "").trim();
    if (!displaySku) return;
    const displayUpper = displaySku.toUpperCase().replace(/\s+/g, "");
    const norm = normalizeSkuKey(displaySku);
    if (!norm || seenSkus.has(norm)) return;
    seenSkus.add(norm);

    if (isAccessoryScope) {
      const acc = accBySku.get(norm);
      if (acc) {
        rows.push({
          key: `${rule.id}-sku-${displayUpper}-${idx}`,
          sku: String(acc.SKU || displaySku).trim(),
          itemType: "Accessory",
          productName: String(acc.Nama_Produk || acc.SKU || displaySku).trim(),
          categoryLabel: cleanAccessoryBrand(acc),
          unitPrice: pickMasterPrice(acc.SRP, acc.Promo),
          isFallback: false,
        });
        return;
      }
      const dev = deviceBySku.get(norm);
      if (dev) {
        rows.push({
          key: `${rule.id}-sku-${displayUpper}-${idx}`,
          sku: String(dev.SKU || displaySku).trim(),
          itemType: "Accessory",
          productName: formatDeviceFullName(dev),
          categoryLabel: cleanDeviceLob(dev, rule.targetLob),
          unitPrice: pickMasterPrice(dev.SRP, dev.Promo),
          isFallback: false,
        });
        return;
      }
    } else {
      const dev = deviceBySku.get(norm);
      if (dev) {
        rows.push({
          key: `${rule.id}-sku-${displayUpper}-${idx}`,
          sku: String(dev.SKU || displaySku).trim(),
          itemType: "Device",
          productName: formatDeviceFullName(dev),
          categoryLabel: cleanDeviceLob(dev, rule.targetLob),
          unitPrice: pickMasterPrice(dev.SRP, dev.Promo),
          isFallback: false,
        });
        return;
      }
      const acc = accBySku.get(norm);
      if (acc) {
        rows.push({
          key: `${rule.id}-sku-${displayUpper}-${idx}`,
          sku: String(acc.SKU || displaySku).trim(),
          itemType: "Device",
          productName: String(acc.Nama_Produk || acc.SKU || displaySku).trim(),
          categoryLabel: cleanAccessoryBrand(acc),
          unitPrice: pickMasterPrice(acc.SRP, acc.Promo),
          isFallback: false,
        });
        return;
      }
    }

    // SKU belum terdaftar di master katalog — tetap tampilkan fallback
    const fallbackName =
      rawSkus.length === 1 && rawKeywords.length > 0 && String(rawKeywords[0] || "").trim()
        ? String(rawKeywords[0]).trim()
        : displaySku;

    rows.push({
      key: `${rule.id}-fb-sku-${displayUpper}-${idx}`,
      sku: displaySku,
      itemType,
      productName: fallbackName,
      categoryLabel:
        String(rule.targetLob || "").trim() ||
        (isAccessoryScope ? String(rule.providerName || "").trim() || "Aksesoris" : "Device"),
      unitPrice: 0,
      isFallback: true,
    });
  });

  // Cocokkan keyword jika relevan (atau tampilkan fallback keyword saat targetSkus kosong)
  rawKeywords.forEach((rawKw, kwIdx) => {
    const kw = String(rawKw || "").trim();
    if (!kw) return;
    const kwUpper = kw.toUpperCase();

    if (isAccessoryScope) {
      let matchedAny = false;
      for (const acc of accessories) {
        const skuStr = String(acc?.SKU || "").trim();
        const norm = normalizeSkuKey(skuStr);
        if (!norm) continue;
        const haystack = `${acc.Nama_Produk || ""} ${acc.Merk || ""} ${skuStr}`.toUpperCase();
        if (haystack.includes(kwUpper)) {
          matchedAny = true;
          if (!seenSkus.has(norm)) {
            seenSkus.add(norm);
            rows.push({
              key: `${rule.id}-kw-acc-${norm}`,
              sku: skuStr,
              itemType: "Accessory",
              productName: String(acc.Nama_Produk || skuStr).trim(),
              categoryLabel: cleanAccessoryBrand(acc),
              unitPrice: pickMasterPrice(acc.SRP, acc.Promo),
              isFallback: false,
            });
          }
        }
      }
      if (!matchedAny && rawSkus.length === 0) {
        rows.push({
          key: `${rule.id}-fb-kw-${kwIdx}`,
          sku: "—",
          itemType: "Accessory",
          productName: kw,
          categoryLabel: String(rule.providerName || rule.targetLob || "Aksesoris").trim(),
          unitPrice: 0,
          isFallback: true,
        });
      }
    } else {
      let matchedAny = false;
      for (const dev of devices) {
        const skuStr = String(dev?.SKU || "").trim();
        const norm = normalizeSkuKey(skuStr);
        if (!norm) continue;
        const haystack = `${dev.Model || ""} ${dev.Storage || ""} ${dev.LOB || ""} ${skuStr}`.toUpperCase();
        if (haystack.includes(kwUpper)) {
          matchedAny = true;
          if (!seenSkus.has(norm)) {
            seenSkus.add(norm);
            rows.push({
              key: `${rule.id}-kw-dev-${norm}`,
              sku: skuStr,
              itemType: "Device",
              productName: formatDeviceFullName(dev),
              categoryLabel: cleanDeviceLob(dev, rule.targetLob),
              unitPrice: pickMasterPrice(dev.SRP, dev.Promo),
              isFallback: false,
            });
          }
        }
      }
      if (!matchedAny && rawSkus.length === 0) {
        rows.push({
          key: `${rule.id}-fb-kw-${kwIdx}`,
          sku: "—",
          itemType: "Device",
          productName: kw,
          categoryLabel: String(rule.targetLob || "Device").trim(),
          unitPrice: 0,
          isFallback: true,
        });
      }
    }
  });

  return rows;
}
