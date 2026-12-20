import type {
  AccessoryItem,
  CartItem,
  MasterDevice,
  QoalaTier,
} from "@/types/ascg";
import { getSkuLookupCandidates, normalizeSkuKey } from "./storeOperations";
import { formatDeviceDisplayName } from "./barcodeDropdownFormat";

/**
 * Menyelaraskan harga dan metadata item keranjang dengan master data terbaru
 * tanpa menarik uploadParser / xlsx ke bundle halaman utama.
 */
export function syncCartWithMasterData(
  cart: CartItem[],
  data: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: QoalaTier[];
  }
): CartItem[] {
  if (!Array.isArray(cart) || cart.length === 0) return cart;

  const devBySku = new Map<string, MasterDevice>();
  const devById = new Map<string, MasterDevice>();
  (data.devices || []).forEach((d) => {
    for (const cand of getSkuLookupCandidates(d?.SAP_Article)) {
      if (!devBySku.has(cand)) devBySku.set(cand, d);
    }
    if (d?.Device_ID) devById.set(normalizeSkuKey(d.Device_ID), d);
  });

  const accBySku = new Map<string, AccessoryItem>();
  const accById = new Map<string, AccessoryItem>();
  (data.accessories || []).forEach((a) => {
    for (const cand of getSkuLookupCandidates(a?.SAP_Article)) {
      if (!accBySku.has(cand)) accBySku.set(cand, a);
    }
    if (a?.Acc_ID) accById.set(normalizeSkuKey(a.Acc_ID), a);
  });

  const qoalaBySku = new Map<string, { name: string; price: number }>();
  (data.qoalaTiers || []).forEach((q) => {
    if (!q) return;
    if (q.SKU_12_Bln && q.Premi_12_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_12_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (12 Bulan)`,
          price: q.Premi_12_Bln,
        });
      }
    }
    if (q.SKU_18_Bln && q.Premi_18_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_18_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (18 Bulan)`,
          price: q.Premi_18_Bln,
        });
      }
    }
    if (q.SKU_24_Bln && q.Premi_24_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_24_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (24 Bulan)`,
          price: q.Premi_24_Bln,
        });
      }
    }
  });

  return cart.map((item) => {
    const skuCandidates = getSkuLookupCandidates(item.sku);
    const idKey = normalizeSkuKey(item.id);

    if (item.category === "Device") {
      const matched =
        skuCandidates.map((k) => devBySku.get(k)).find(Boolean) || devById.get(idKey);
      if (matched && matched.Harga_SRP_Promo > 0) {
        return {
          ...item,
          name: formatDeviceDisplayName(matched.Model_Varian, matched.Storage),
          segmen: matched.Segmen_Target,
          price: matched.Harga_SRP_Promo,
        };
      }
    }

    if (item.category === "Accessory") {
      const matched =
        skuCandidates.map((k) => accBySku.get(k)).find(Boolean) || accById.get(idKey);
      if (matched && matched.Harga_Promo > 0) {
        return {
          ...item,
          name: matched.Merek
            ? `${matched.Merek} - ${matched.Nama_Produk}`
            : matched.Nama_Produk,
          brand: matched.Merek,
          bestSeller: matched.Label_Best_Seller === "BEST SELLER",
          price: matched.Harga_Promo,
        };
      }
    }

    if (item.category === "Qoala") {
      const matched = skuCandidates.map((k) => qoalaBySku.get(k)).find(Boolean);
      if (matched && matched.price > 0) {
        return {
          ...item,
          name: matched.name,
          price: matched.price,
        };
      }
    }

    return item;
  });
}
