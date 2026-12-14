import type { LobDeviceSpec } from "@/data/lobDevices";
import type { AppleLobCategory, LobDevice } from "@/types/ascg";
import { normalizeAppleLob } from "./deviceCatalogRules";
import {
  compareDeviceModelsDescending,
  stripDeviceNoiseTokens,
} from "./deviceSorting";

export { compareDeviceModelsDescending };

export type ComparisonSpecDevice = LobDeviceSpec & {
  barcode?: string;
  upc?: string;
  color?: string;
  storage?: string;
  fromLegacyTab?: boolean;
  statusSku?: string;
};

/**
 * Menghapus nilai placeholder tidak informatif seperti N/A, #N/A, N/A (Audio / Acc), -, atau kosong.
 */
export function sanitizeComparisonSpecText(raw: unknown): string {
  const txt = String(raw ?? "").trim();
  if (!txt) return "";
  if (/^(?:#?n\/?a|#error!|#ref!|#value!|-+|—|none|null|undefined)$/i.test(txt)) {
    return "";
  }
  if (/\b#?n\/?a\b/i.test(txt)) {
    return "";
  }
  return txt;
}

export function resolveFallbackSpecsByLob(
  lob: AppleLobCategory,
  modelName: string,
  isPro: boolean
): {
  chip: string;
  display: string;
  refreshRate: string;
  camera: string;
  battery: string;
  port: string;
} {
  const upper = modelName.toUpperCase();

  if (lob === "iPhone") {
    return {
      chip: "Apple A-Series Bionic",
      display: "Super Retina XDR OLED",
      refreshRate: isPro ? "120Hz ProMotion" : "60Hz",
      camera: isPro ? "Triple Pro Camera System" : "Dual Camera System",
      battery: "All-Day Video Playback",
      port: /\b(15|16|17|18|19)\b/.test(upper) ? "USB-C & MagSafe" : "Lightning & MagSafe",
    };
  }

  if (lob === "iPad") {
    const isMSeries = /\bM[1-9]\b/i.test(upper);
    return {
      chip: isMSeries ? "Apple M-Series" : "Apple A-Series Chip",
      display: isPro ? "Liquid Retina XDR / Tandem OLED" : "Liquid Retina Display",
      refreshRate: isPro ? "120Hz ProMotion" : "60Hz",
      camera: "12MP Wide + Center Stage Front Camera",
      battery: "Hingga 10 jam penggunaan nirkabel",
      port: /\b(GEN\s*[6-9]|MINI\s*5)\b/i.test(upper) ? "Lightning & Smart Connector" : "USB-C / Smart Connector",
    };
  }

  if (lob === "MacBook") {
    const isIntel = /\bINTEL\b/i.test(upper);
    return {
      chip: isIntel ? "Intel Core Processor" : "Apple Silicon M-Series",
      display: isPro ? "Liquid Retina XDR Display" : "Liquid Retina Display",
      refreshRate: isPro ? "120Hz ProMotion" : "60Hz",
      camera: /\b(M[2-9]|14|15|16|NEO)\b/i.test(upper) ? "1080p FaceTime HD Camera" : "720p FaceTime HD Camera",
      battery: "Hingga 18 jam daya tahan baterai",
      port: /\bM1\b/i.test(upper) && !isPro ? "2x Thunderbolt / USB 4" : "MagSafe 3 & Thunderbolt / USB 4",
    };
  }

  if (lob === "Apple Watch") {
    return {
      chip: "Apple SiP Dual-Core",
      display: "Retina LTPO OLED Display",
      refreshRate: "LTPO Always-On OLED",
      camera: "Sensor Detak Jantung, EKG & Keselamatan",
      battery: /\bULTRA\b/i.test(upper) ? "Hingga 36 jam" : "Hingga 18 jam",
      port: "Magnetic Charger + Bluetooth",
    };
  }

  // AirPods
  return {
    chip: /\bPRO\s*3\b/i.test(upper) ? "Apple H3 Chip" : /\b(4|5|PRO\s*2)\b/i.test(upper) ? "Apple H2 Chip" : "Apple H1 Audio Chip",
    display: /\bMAX\b/i.test(upper) ? "Over-Ear Knit Mesh Canopy" : /\bPRO\b/i.test(upper) ? "In-Ear Silicone Ear Tips" : "Open-Ear Ergonomis",
    refreshRate: "Adaptive EQ & Spatial Audio",
    camera: /\b(PRO|ANC|MAX)\b/i.test(upper) ? "Active Noise Cancellation & Transparency Mode" : "Dual Beamforming Mics & Optical Sensor",
    battery: /\bMAX\b/i.test(upper) ? "Hingga 20 jam dengar" : "Hingga 24–30 jam (dengan Charging Case)",
    port: /\b(4|5|PRO\s*3|MAX.*2|USB-C)\b/i.test(upper) ? "USB-C + MagSafe / Bluetooth" : "Lightning + Bluetooth",
  };
}

/**
 * Mengubah nama model perangkat agar HANYA menampilkan tipe/seri perangkat bersih
 * (tanpa kapasitas penyimpanan GB/TB, tanpa warna, tanpa kode region, tanpa tag (Legacy) atau • Rilis YYYY).
 */
export function formatBaselineDeviceTypeLabel(
  rawModel: string,
  lob?: AppleLobCategory,
  rawChip = "",
  rawYear?: number | string
): string {
  const source = String(rawModel || "").trim();
  if (!source) return "";

  const resolvedLob =
    lob ||
    (() => {
      const detected = normalizeAppleLob("", source);
      return detected === "Other" ? "iPhone" : detected;
    })();

  const cleanedBase = stripDeviceNoiseTokens(source);
  const upper = `${source} ${rawChip}`.toUpperCase();

  if (resolvedLob === "iPhone") {
    let s = cleanedBase
      .replace(/\s*\(\s*(?:Base|Standard|Regular)\s*\)/gi, "")
      .replace(/\bIPHONE\b/gi, "iPhone")
      .replace(/\bPRO\s+MAX\b/gi, "Pro Max")
      .replace(/\bPRO\b/gi, "Pro")
      .replace(/\bMAX\b/gi, "Max")
      .replace(/\bPLUS\b/gi, "Plus")
      .replace(/\bAIR\b/gi, "Air")
      .replace(/\bMINI\b/gi, "mini")
      .replace(/\b17E\b/gi, "17e")
      .replace(/\b16E\b/gi, "16e")
      .replace(/\bSE\s*\(\s*GEN\s*([1-3])\s*\)/gi, "SE (Gen $1)")
      .replace(/\bSE\s*([1-3])\b/gi, "SE (Gen $1)")
      .replace(/\bSE\s*2022\b/gi, "SE (Gen 3)")
      .replace(/\bSE\s*2020\b/gi, "SE (Gen 2)")
      .replace(/\bXS\s+MAX\b/gi, "XS Max")
      .replace(/\bXS\b/gi, "XS")
      .replace(/\bXR\b/gi, "XR")
      .replace(/\s+/g, " ")
      .trim();
    return s || source;
  }

  if (resolvedLob === "iPad") {
    // Pertahankan label gabungan Tab 8 jika memang berpola "&" atau "/"
    if (/11"\s*[&/]\s*(?:12\.9|13)"/i.test(cleanedBase)) {
      return cleanedBase;
    }

    if (/\bIPAD\s*PRO\b/i.test(upper)) {
      const size = /\b13(?:\b|-INCH)/i.test(upper)
        ? '13"'
        : /\b12\.9\b/i.test(upper)
        ? '12.9"'
        : '11"';
      const chipMatch = upper.match(/\b(M[1-9])\b/);
      let chip = chipMatch ? chipMatch[1] : "";
      if (!chip) {
        const yearStr = `${source} ${rawYear || ""}`;
        if (/\b2022\b|\b6TH\b|\b5TH\b/i.test(yearStr)) chip = "M2";
        else if (/\b2021\b|\b3RD\b/i.test(yearStr)) chip = "M1";
        else chip = "M4";
      }
      return `iPad Pro ${size} (${chip})`;
    }

    if (/\bIPAD\s*AIR\b/i.test(upper)) {
      const isGen5 = /\b5TH\b|\bGEN\s*5\b|\bM1\b/i.test(upper);
      const size = /\b13(?:\b|-INCH)/i.test(upper)
        ? '13"'
        : /\b10\.9\b/i.test(upper) || isGen5
        ? '10.9"'
        : '11"';
      const chipMatch = upper.match(/\b(M[1-9])\b/);
      let chip = chipMatch ? chipMatch[1] : "";
      if (!chip) {
        if (isGen5) chip = "M1";
        else if (/\b-PAC\b/i.test(source)) chip = "M2";
        else chip = "M3";
      }
      return `iPad Air ${size} (${chip})`;
    }

    if (/\bIPAD\s*MINI\b/i.test(upper)) {
      const genMatch = upper.match(/\b(?:MINI|GEN)\s*(\d+)\b/);
      const g = genMatch ? genMatch[1] : "";
      if (g === "7" || /\bA17\s*PRO\b/i.test(upper)) return "iPad mini (Gen 7)";
      if (g) return `iPad mini (Gen ${g})`;
      return "iPad mini";
    }

    if (/\b11-INCH\s+IPAD\b|\bGEN\s*11\b|\b11TH\b|\bA16\b/i.test(upper)) {
      return 'iPad 11" (Gen 11 / A16)';
    }

    const genMatch = upper.match(/\b(\d+)(?:TH|RD|ND|ST)\b|\bGEN\s*(\d+)\b/);
    const genNum = genMatch ? genMatch[1] || genMatch[2] : "";
    if (genNum) return `iPad (Gen ${genNum})`;

    return cleanedBase || "iPad";
  }

  if (resolvedLob === "MacBook") {
    if (/\bINTEL\b|\bCORE\s*I[3579]\b/i.test(upper)) {
      return "MacBook Air / Pro (Intel Core i5 / i7)";
    }
    if (/\bMACBOOK\s*NEO\b|\bMBN\b/i.test(upper)) {
      return 'MacBook Neo 13"';
    }
    if (/14"\s*[&/]\s*16"/i.test(cleanedBase) || /13"\s*[&/]\s*15"/i.test(cleanedBase)) {
      return cleanedBase;
    }

    const chipRawMatch = source.toUpperCase().match(/\b(M[1-9])(?:\s*\/\s*|\s+)?(ULTRA|MAX|PRO)?\b/) ||
      upper.match(/\b(M[1-9])(?:\s*\/\s*|\s+)?(ULTRA|MAX|PRO)?\b/);
    let chipLabel = "";
    if (chipRawMatch) {
      const gen = chipRawMatch[1];
      const tier = chipRawMatch[2]
        ? ` ${chipRawMatch[2].charAt(0)}${chipRawMatch[2].slice(1).toLowerCase()}`
        : "";
      chipLabel = `${gen}${tier}`;
      // Penajaman SKU MBP M3 tanpa kata PRO/MAX eksplisit di deskripsi SAP (berdasar jumlah core CPU)
      if (gen === "M3" && !tier) {
        if (/\b(?:14C|16C)\b/i.test(upper)) chipLabel = "M3 Max";
        else if (/\b(?:11C|12C)\b/i.test(upper)) chipLabel = "M3 Pro";
      } else if (gen === "M2" && !tier && /\b(?:MBP|MACBOOK\s*PRO)\b/i.test(upper) && /\b(?:14|16)\b/.test(upper)) {
        if (/\b(?:30C|38C)\b/i.test(upper)) chipLabel = "M2 Max";
        else if (/\b12C\b/i.test(upper)) chipLabel = "M2 Pro";
      }
    } else if (/\bMBA\s*13\.3\b|\b7C\s*GPU\b/i.test(upper)) {
      chipLabel = "M1";
    } else if (/\bMBA\s*13\.6\b/i.test(upper)) {
      chipLabel = "M2";
    }

    if (/\bMBA\b|\bMACBOOK\s*AIR\b/i.test(upper)) {
      const size = /\b15(?:\.3)?\b/i.test(upper) ? '15"' : '13"';
      return chipLabel ? `MacBook Air ${size} (${chipLabel})` : `MacBook Air ${size}`;
    }

    if (/\bMBP\b|\bMACBOOK\s*PRO\b/i.test(upper)) {
      const size = /\b16(?:\.2)?\b/i.test(upper)
        ? '16"'
        : /\b14(?:\.2)?\b/i.test(upper)
        ? '14"'
        : '13"';
      return chipLabel ? `MacBook Pro ${size} (${chipLabel})` : `MacBook Pro ${size}`;
    }

    return cleanedBase || source;
  }

  if (resolvedLob === "Apple Watch") {
    if (/\bULTRA\s*4\b/i.test(upper)) return "Apple Watch Ultra 4";
    if (/\bULTRA\s*3\b/i.test(upper)) return "Apple Watch Ultra 3";
    if (/\bULTRA\s*2\b/i.test(upper)) return "Apple Watch Ultra 2";
    if (/\bULTRA\b/i.test(upper)) return "Apple Watch Ultra (Gen 1)";
    if (/\b(?:SERIES|WATCH)\s*12\b/i.test(upper)) return "Apple Watch Series 12";
    if (/\b(?:SERIES|WATCH)\s*11\b/i.test(upper)) return "Apple Watch Series 11";
    if (/\b(?:SERIES|WATCH)\s*10\b/i.test(upper)) return "Apple Watch Series 10";
    if (/\bSE\s*3\b|\bSE\s*\(?\s*GEN\s*3\b/i.test(upper)) return "Apple Watch SE 3";
    if (/\bSE\s*2\b|\bSE\s*\(?\s*GEN\s*2\b/i.test(upper)) return "Apple Watch SE (Gen 2)";
    if (/\bSE\s*1\b|\bSE\s*\(?\s*GEN\s*1\b/i.test(upper)) return "Apple Watch SE (Gen 1)";
    if (/\bAPPLE\s*WATCH\s*SE\b/i.test(upper)) {
      return /\b(ST|STAR|MI|INK|LG|DN|BC|IND|SOA)\b/i.test(upper)
        ? "Apple Watch SE (Gen 2)"
        : "Apple Watch SE (Gen 1)";
    }
    const sMatch = upper.match(/\b(?:SERIES|WATCH|S)\s*(\d+)\b/);
    if (sMatch) return `Apple Watch Series ${sMatch[1]}`;
    return cleanedBase || "Apple Watch";
  }

  // AirPods
  if (/\bAIRPODS\s*PRO\s*3\b/i.test(upper)) return "AirPods Pro 3";
  if (/\bAIRPODS\s*PRO\s*(?:\(?\s*GEN\s*)?2\b/i.test(upper)) return "AirPods Pro (Gen 2)";
  if (/\bAIRPODS\s*PRO\b/i.test(upper)) return "AirPods Pro (Gen 1)";
  if (/\bAIRPODS\s*MAX\b/i.test(upper)) {
    const isGen2 = /\b(?:GEN\s*2|USB-C|USBC|2024|2025|2026)\b/i.test(upper);
    return isGen2 ? "AirPods Max (Gen 2 USB-C)" : "AirPods Max (Gen 1)";
  }
  if (/\bAIRPODS\s*5\b/i.test(upper)) {
    return /\(WC\)|WIRELESS|ANC/i.test(upper)
      ? "AirPods 5 (Wireless Charging)"
      : "AirPods 5";
  }
  if (/\bAIRPODS\s*4\b/i.test(upper)) {
    return /ANC|NOISE/i.test(upper)
      ? "AirPods 4 with Active Noise Cancellation"
      : "AirPods 4";
  }
  const apGenMatch = upper.match(/\bAIRPODS\s*(?:\(?\s*GEN\s*)?([1-3])\b/);
  if (apGenMatch) return `AirPods (Gen ${apGenMatch[1]})`;

  return cleanedBase || source;
}

export function normalizeBaselineDedupKey(modelLabel: string): string {
  return formatBaselineDeviceTypeLabel(modelLabel)
    .toLowerCase()
    .replace(/["""]/g, "")
    .replace(/\s*—[^)]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Membersihkan, menduplikasi-hapus (1x per tipe perangkat), menyingkirkan entri gabungan "&"
 * bila varian ukuran spesifik sudah tersedia, lalu mengurutkan descending (terbaru di atas).
 */
export function deduplicateAndSortBaselineDevices<T extends { model: string }>(
  items: T[],
  lob: AppleLobCategory
): T[] {
  const seenKeys = new Set<string>();
  const deduped: T[] = [];

  for (const d of items) {
    const cleanModel = formatBaselineDeviceTypeLabel(d.model, lob);
    if (!cleanModel) continue;
    const key = normalizeBaselineDedupKey(cleanModel);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push({ ...d, model: cleanModel });
  }

  // Hilangkan entri gabungan ("&" atau "/") jika entri spesifik untuk chip/seri yang sama sudah ada
  const filtered = deduped.filter((item) => {
    if (!/[&/]/.test(item.model)) return true;
    if (/intel\s+core/i.test(item.model)) return true;
    const prefixMatch = item.model.match(
      /^(iPad\s+(?:Pro|Air|mini)|MacBook\s+(?:Pro|Air)|iPhone|Apple\s+Watch)/i
    );
    if (!prefixMatch) return true;
    const prefix = prefixMatch[1].toLowerCase();
    const chipTokens = Array.from(
      new Set(
        (item.model.match(/\bm[1-9](?:\s+(?:ultra|max|pro))?\b/gi) || []).map((c) =>
          c.toLowerCase().replace(/\s+/g, " ")
        )
      )
    );
    if (chipTokens.length > 0) {
      return !deduped.some((other) => {
        if (other === item || /[&/]/.test(other.model)) return false;
        const om = other.model.toLowerCase();
        return (
          om.startsWith(prefix) &&
          chipTokens.some((ct) => om.includes(`(${ct})`) || om.includes(`(${ct} `))
        );
      });
    }
    const genTokens = item.model
      .split(/[&/]/)
      .map((part) => part.replace(/^.*?\b(gen\s*\d+|series\s*\d+|\d{1,2}|se|xs|xr)\b.*$/i, "$1").toLowerCase().trim())
      .filter(Boolean);
    if (genTokens.length >= 2) {
      return !deduped.some((other) => {
        if (other === item || /[&/]/.test(other.model)) return false;
        const om = other.model.toLowerCase();
        return om.startsWith(prefix) && genTokens.some((gt) => om.includes(gt));
      });
    }
    return true;
  });

  filtered.sort((a, b) => compareDeviceModelsDescending(a.model, b.model, lob));
  return filtered;
}

export function parseAppleIntelligenceFlag(
  rawValue: unknown,
  lob: AppleLobCategory
): boolean {
  const txt = String(rawValue ?? "").trim().toLowerCase();
  if (lob === "Apple Watch" || lob === "AirPods") return false;
  if (!txt) return false;
  if (txt.includes("tidak") || txt.includes("belum") || txt.includes("no")) return false;
  return txt.includes("mendukung") || txt.includes("didukung") || txt === "ya" || txt === "yes" || txt === "true";
}

export function mapLobDeviceToComparisonSpec(
  dev: LobDevice,
  referenceCatalog: LobDeviceSpec[] = []
): ComparisonSpecDevice | null {
  const rawModel = String(dev.Model_Varian || "").trim();
  if (!rawModel) return null;

  const detectedLob = normalizeAppleLob(String(dev.Kategori_LOB || ""), rawModel);
  if (detectedLob === "Other") return null;

  const cleanLabel = formatBaselineDeviceTypeLabel(
    rawModel,
    detectedLob,
    dev.Chipset_dan_Spec,
    dev.Tahun_Rilis
  );
  const isPro = /\b(PRO|MAX|ULTRA)\b/i.test(cleanLabel);
  const yearNum =
    Number(String(dev.Tahun_Rilis || "").match(/\d{4}/)?.[0] || 2022) || 2022;

  const refMatch = referenceCatalog.find(
    (r) =>
      r.lob === detectedLob &&
      normalizeBaselineDedupKey(r.model) === normalizeBaselineDedupKey(cleanLabel)
  );
  const defaults = resolveFallbackSpecsByLob(detectedLob, cleanLabel, isPro);

  const chip =
    sanitizeComparisonSpecText(dev.Chipset_dan_Spec) ||
    sanitizeComparisonSpecText(refMatch?.chip) ||
    defaults.chip;

  const rawDisplay =
    sanitizeComparisonSpecText(dev.Layar_atau_Desain) ||
    sanitizeComparisonSpecText(refMatch?.display) ||
    defaults.display;

  const refreshMatch = rawDisplay.match(/\b(120Hz(?:\s*ProMotion)?|60Hz|90Hz|LTPO[^,;)]*)\b/i);
  const refreshRate =
    (refreshMatch ? refreshMatch[1] : "") ||
    sanitizeComparisonSpecText(refMatch?.refreshRate) ||
    defaults.refreshRate;

  const camera =
    sanitizeComparisonSpecText(dev.Kamera_Sensor) ||
    sanitizeComparisonSpecText(dev.Fitur_Utama) ||
    sanitizeComparisonSpecText(refMatch?.camera) ||
    defaults.camera;

  const battery =
    sanitizeComparisonSpecText(dev.Baterai) ||
    sanitizeComparisonSpecText(dev.Baterai_dan_Port) ||
    sanitizeComparisonSpecText(refMatch?.battery) ||
    defaults.battery;

  const port =
    sanitizeComparisonSpecText(dev.Port_dan_Koneksi) ||
    sanitizeComparisonSpecText(refMatch?.port) ||
    defaults.port;

  const appleIntelligence = parseAppleIntelligenceFlag(dev.Apple_Intelligence, detectedLob);

  return {
    id: `tab8-${dev.LOB_ID || cleanLabel}`,
    sku: dev.LOB_ID || `TAB8-${cleanLabel}`,
    lob: detectedLob,
    model: cleanLabel,
    variant: "Legacy",
    year: yearNum,
    isActive: false,
    fromLegacyTab: true,
    segment: isPro ? "Pro/Flagship" : "Base/Entry",
    price: 0,
    chip,
    chipScore:
      refMatch?.chipScore ||
      Math.max(38, Math.min(92, 42 + Math.max(0, yearNum - 2016) * 5 + (isPro ? 4 : 0))),
    display: rawDisplay,
    refreshRate,
    camera,
    battery,
    port,
    appleIntelligence,
    keyHighlights: [],
  };
}
