import type { AppleLobCategory } from "@/types/ascg";
import { compareMasterDeviceSelections, stripDeviceNoiseTokens } from "./deviceSorting";

export interface ClassifiableDevice {
  id?: string;
  sku?: string;
  lob: AppleLobCategory | string;
  model: string;
  variant?: string;
  chip?: string;
  year?: number | string;
  isActive?: boolean;
}

export function normalizeAppleLob(rawLob: string, modelOrDesc = ""): AppleLobCategory | "Other" {
  const desc = String(modelOrDesc || "").toUpperCase();
  const combined = `${rawLob || ""} ${desc}`.toUpperCase();

  if (/\bIPHONE\b/.test(desc) || /\bIPHONE\b/.test(combined) || /\bSMARTPHONE\b/.test(combined)) {
    return "iPhone";
  }
  if (/\bIPAD\b/.test(desc) || /\bIPAD\b/.test(combined)) {
    return "iPad";
  }
  if (
    /\bWATCH\b/.test(desc) ||
    /\bAPPLE\s*WATCH\b/.test(combined) ||
    /\bAW\s*(SE|S\d+|SERIES|ULTRA)/i.test(desc)
  ) {
    return "Apple Watch";
  }
  if (/\bAIRPODS\b/.test(desc) || /\bAIRPODS\b/.test(combined)) {
    return "AirPods";
  }
  if (
    /\b(MACBOOK|MBA|MBP|MBN|IMAC|MAC\s*MINI|MAC\s*STUDIO|STUDIO\s*DISPLAY)\b/.test(desc) ||
    /\bMACBOOK\b/.test(combined) ||
    /\bMAC\b/.test(combined)
  ) {
    return "MacBook";
  }
  return "Other";
}

function isDesktopOrAccessoryMac(text: string): boolean {
  return /\b(IMAC|MAC\s*MINI|MAC\s*STUDIO|STUDIO\s*DISPLAY|MAC\s*PRO)\b/i.test(text);
}

/**
 * Menentukan secara deterministik apakah unit masuk daftar Rekomendasi Upgrade (Unit Aktif)
 * atau Baseline (Seri Lama) sesuai Catatan Revisi:
 * - iPhone: Active = iPhone 15 ke atas; Baseline = iPhone 14 ke bawah
 * - iPad: Active = iPad Gen 11+, iPad Pro M5+, iPad Air terbaru (M3/M4+), iPad mini 7+
 * - MacBook: Active = MacBook Neo, MacBook Air/Pro M4+; Baseline = M3 ke bawah (tanpa iMac/Mini/Studio)
 * - Apple Watch: Active = SE 3, Series 11, Series 12, Ultra 3, Ultra 4
 * - AirPods: Active = AirPods 4 Series, AirPods 5 Series, AirPods Pro 3, AirPods Max (Gen 2 / USB-C)
 */
export function classifyDeviceEligibility(
  dev: ClassifiableDevice
): "upgrade" | "baseline" | "exclude" {
  const lob = normalizeAppleLob(String(dev.lob || ""), dev.model);
  const model = String(dev.model || "").trim();
  const sku = String(dev.sku || "").trim();
  const chip = String(dev.chip || "").trim();
  const variant = String(dev.variant || "").trim();
  const text = `${model} ${chip} ${variant}`.toUpperCase();

  if (!model || lob === "Other") return "exclude";

  if (lob === "iPhone") {
    if (/\bDUO\b/i.test(text)) return "exclude";

    // iPhone 15 ke atas -> Active Upgrade ONLY
    if (
      /\bIPHONE\s*(15|16|16E|17|17E|18|19|AIR)\b/i.test(text) ||
      /\bIPHONE\s*1[5-9]\b/i.test(text)
    ) {
      return "upgrade";
    }

    // iPhone 14 ke bawah -> Baseline ONLY
    if (
      /\bIPHONE\s*(14|13|12|11|XR|XS|X|SE|8|7|6)\b/i.test(text) ||
      /\bIPHONE\s*(1[0-4]|[6-9])\b/i.test(text)
    ) {
      return "baseline";
    }

    return dev.isActive === false ? "baseline" : "exclude";
  }

  if (lob === "iPad") {
    // 1. iPad Pro: Chip M5 ke atas ONLY
    if (/\bIPAD\s*PRO\b/i.test(text)) {
      if (/\bM[5-9]\b/i.test(text)) return "upgrade";
      return "baseline";
    }

    // 2. iPad Air: Generasi terbaru (M3/M4+ atau 11-inch / 13-inch iPad Air SKU *4PA/A)
    if (/\bIPAD\s*AIR\b/i.test(text)) {
      if (/\b(5TH|4TH|GEN\s*[345]|M1|M2)\b/i.test(text)) return "baseline";
      if (
        /\bM[3-9]\b/i.test(text) ||
        /\b\d{2}-INCH\s+IPAD\s+AIR\b/i.test(text) ||
        /4PA\/A$/i.test(sku)
      ) {
        return "upgrade";
      }
      // IPAD AIR 11 WIFI (MU...3PA/A) 2024 M2
      return "baseline";
    }

    // 3. iPad mini: Generasi terbaru (Gen 7 / A17 Pro+)
    if (/\bIPAD\s*MINI\b/i.test(text)) {
      if (/\b(MINI\s*[7-9]|GEN\s*[7-9]|A1[7-9])\b/i.test(text)) return "upgrade";
      return "baseline";
    }

    // 4. iPad reguler: Gen 11 (A16) ke atas
    if (/\bIPAD\b/i.test(text)) {
      if (/\b(GEN\s*(1[1-9]|[2-9]\d)|A1[6-9]|11TH|12TH)\b/i.test(text)) return "upgrade";
      if (/^\s*11-INCH\s+IPAD\b/i.test(model) || /4PA\/A$/i.test(sku)) return "upgrade";
      return "baseline";
    }

    return "baseline";
  }

  if (lob === "MacBook") {
    if (isDesktopOrAccessoryMac(text)) return "exclude";

    // MacBook Neo selalu unit aktif
    if (/\bMACBOOK\s*NEO\b|\bMBN\b/i.test(text)) return "upgrade";

    // Chip M4 ke atas -> Active Upgrade
    if (/\bM[4-9]\b/i.test(text)) return "upgrade";

    // Chip M3, M2, M1, Intel atau deskripsi 8C/7C generasi lama -> Baseline
    if (
      /\b(M1|M2|M3|INTEL|CORE\s*I[3579])\b/i.test(text) ||
      /\bMBA\s*13\.3\b/i.test(text) ||
      /\b8C\s*(CPU|GPU)\b/i.test(text) ||
      /\b10C\s*GPU\b/i.test(text)
    ) {
      return "baseline";
    }

    return dev.isActive === false ? "baseline" : "exclude";
  }

  if (lob === "Apple Watch") {
    // Active: SE 3, Series 11, Series 12, Ultra 3, Ultra 4 (dan lebih baru)
    if (/\bSE\s*[3-9]\b|\bSE3\b/i.test(text)) return "upgrade";
    if (/\b(SERIES\s*1[1-9]|WATCH\s+1[1-9]\b|\bS1[1-9]\b)/i.test(text)) return "upgrade";
    if (/\bULTRA\s*[3-9]\b|\bAWU[3-9]\b/i.test(text)) return "upgrade";

    return "baseline";
  }

  if (lob === "AirPods") {
    // Active: AirPods 4 Series, AirPods 5 Series, AirPods Pro 3, AirPods Max (Gen 2 / USB-C)
    if (/\bAIRPODS\s*[4-9]\b/i.test(text)) return "upgrade";
    if (/\bAIRPODS\s*PRO\s*[3-9]\b/i.test(text)) return "upgrade";
    if (
      /\bAIRPODS\s*MAX\b/i.test(text) &&
      (/\b(GEN\s*2|USB-C|USBC|2024|2025|2026)\b/i.test(text) || Number(dev.year) >= 2024)
    ) {
      return "upgrade";
    }

    return "baseline";
  }

  return "exclude";
}

/**
 * Mengambil nama seri/model bersih untuk pengelompokan varian di dropdown Model B
 * tanpa mencampur warna & kapasitas ke dalam nama dropdown utama.
 */
export function cleanUpgradeModelGroupName(rawModel: string, lob: AppleLobCategory): string {
  let s = String(rawModel || "")
    .replace(/-(IND25|IND|ID\s*\d*|PAC|SOA)\b/gi, "")
    .trim();
  if (!s) return "";

  if (lob === "iPhone") {
    s = s
      .replace(/\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB)\b/gi, "")
      .replace(/\bULTRA[-\s]?THIN\b/gi, "")
      .replace(/\(\s*PRODUCT\s*\)\s*RED|\bPRODUCT\s*\(?\s*RED\s*\)?/gi, "")
      .replace(
        /\b(BLACK TITANIUM|WHITE TITANIUM|NATURAL TITANIUM|DESERT TITANIUM|BLUE TITANIUM|COSMIC ORANGE|COSMIC BLUE|CLOUD WHITE|LIGHT GOLD|SOFT PINK|DEEP BLUE|MIST BLUE|NIGHT SKY|STAR WHITE|SKY BLUE|SPACE GREY|SPACE GRAY|SPACE BLACK|ROSE GOLD|JET BLACK|DARK TEAL|SAGE GREEN|ALPINE GREEN|SIERRA BLUE|PACIFIC BLUE|DEEP PURPLE|GRAPHITE|ULTRAMARINE|BURGUNDY|GLACIER|TITANIUM|TEAL|STARLIGHT|MIDNIGHT|SILVER|GOLD|BLUE|PINK|PURPLE|GREEN|SAGE|LAVENDER|YELLOW|ORANGE|CORAL|BLACK|WHITE|CLOUD|LIGHT|SOFT|PRODUCT|RED|BASE|CITRUS|INDIGO|BLUSH|NATURAL|OBSIDIAN|BRONZE|COBALT|SAND|CREAM|SLATE)\b/gi,
        ""
      )
      .replace(/\(\s*(?:20\d{2})?\s*\)/g, "")
      .replace(/\s*[-•]+\s*$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // Kapitalisasi rapi bila uppercase penuh
    if (s === s.toUpperCase()) {
      s = s
        .replace(/\bIPHONE\b/gi, "iPhone")
        .replace(/\bPRO\b/gi, "Pro")
        .replace(/\bMAX\b/gi, "Max")
        .replace(/\bPLUS\b/gi, "Plus")
        .replace(/\bAIR\b/gi, "Air")
        .replace(/\b17E\b/gi, "17e")
        .replace(/\b16E\b/gi, "16e");
    }
    return s;
  }

  if (lob === "Apple Watch") {
    const upper = s.toUpperCase();
    if (/\b(?:ULTRA\s*4|AWU4)\b/.test(upper)) return "Apple Watch Ultra 4";
    if (/\b(?:ULTRA\s*3|AWU3)\b/.test(upper)) return "Apple Watch Ultra 3";
    if (/\b(?:WATCH\s*12|SERIES\s*12|S12)\b/.test(upper)) return "Apple Watch Series 12";
    if (/\b(?:WATCH\s*11|SERIES\s*11|S11)\b/.test(upper)) return "Apple Watch Series 11";
    if (/\bSE\s*3\b|\bSE3\b/.test(upper)) return "Apple Watch SE 3";
  }

  if (lob === "MacBook") {
    const upper = s.toUpperCase();
    const chipMatch = upper.match(/\b(M[4-9])(?:\s*\/\s*|\s+)?(ULTRA|MAX|PRO)?\b/);
    const formattedChip = chipMatch
      ? `${chipMatch[1]}${
          chipMatch[2]
            ? ` ${chipMatch[2].charAt(0)}${chipMatch[2].slice(1).toLowerCase()}`
            : ""
        }`
      : "";
    if (/\bMBN\b|\bMACBOOK\s*NEO\b/.test(upper)) return 'MacBook Neo 13"';
    if (/\bMBA\b|\bMACBOOK\s*AIR\b/.test(upper)) {
      const size = /\b15(?:\.3)?\b/.test(upper) ? '15"' : '13"';
      return formattedChip ? `MacBook Air ${size} (${formattedChip})` : `MacBook Air ${size}`;
    }
    if (/\bMBP\b|\bMACBOOK\s*PRO\b/.test(upper)) {
      const size = /\b16(?:\.2)?\b/.test(upper) ? '16"' : '14"';
      return formattedChip ? `MacBook Pro ${size} (${formattedChip})` : `MacBook Pro ${size}`;
    }
  }

  if (lob === "iPad") {
    const upper = s.toUpperCase();
    if (/\bIPAD\s*PRO\b/.test(upper)) {
      const size = /\b13\b/.test(upper) ? '13"' : '11"';
      const chipM = upper.match(/\b(M[5-9])\b/);
      return `iPad Pro ${size} (${chipM ? chipM[1] : "M5"})`;
    }
    if (/\bIPAD\s*AIR\b/.test(upper)) {
      const size = /\b13\b/.test(upper) ? '13"' : '11"';
      const chipM = upper.match(/\b(M[3-9])\b/);
      return `iPad Air ${size} (${chipM ? chipM[1] : "M3"})`;
    }
    if (/\bIPAD\s*MINI\b/.test(upper)) {
      const gen=upper.match(/\bMINI\s*(?:\(?\s*GEN\s*)?(\d+)\b/)?.[1]||upper.match(/\bGEN\s*(\d+)\b/)?.[1]||"7";
      return `iPad mini (Gen ${gen})`;
    }
    if (/\b11-INCH\s+IPAD\b|\bGEN\s*11\b|\b11TH\b/i.test(upper)) {
      return 'iPad 11" (Gen 11 / A16)';
    }
  }

  if (lob === "AirPods") {
    const upper = s.toUpperCase();
    if (/\bAIRPODS\s*PRO\s*3\b/.test(upper)) return "AirPods Pro 3";
    if (/\bAIRPODS\s*MAX\b/.test(upper)) return "AirPods Max (Gen 2 USB-C)";
    if (/\bAIRPODS\s*5\b/.test(upper)) {
      return /\(WC\)|WIRELESS|ANC/i.test(upper)
        ? "AirPods 5 (Wireless Charging)"
        : "AirPods 5";
    }
    if (/\bAIRPODS\s*4\b/.test(upper)) {
      return /ANC|NOISE/i.test(upper)
        ? "AirPods 4 with Active Noise Cancellation"
        : "AirPods 4";
    }
  }

  return s;
}

export interface CascadingDeviceProduct {
  id: string;
  sku: string;
  lob: AppleLobCategory;
  deviceType: string;
  variantLabel: string;
  storage: string;
  color: string;
  price: number;
  normalPrice: number;
  isUpgradeActive: boolean;
  raw: any;
}

const ORDERED_LOBS: AppleLobCategory[] = [
  "iPhone",
  "iPad",
  "MacBook",
  "Apple Watch",
  "AirPods",
];

const MULTI_COLORS: Array<[RegExp, string]> = [
  [/\bBLACK TITANIUM\b/i, "Black Titanium"],
  [/\bWHITE TITANIUM\b/i, "White Titanium"],
  [/\bNATURAL TITANIUM\b/i, "Natural Titanium"],
  [/\bDESERT TITANIUM\b/i, "Desert Titanium"],
  [/\bCOSMIC ORANGE\b/i, "Cosmic Orange"],
  [/\bCLOUD WHITE\b/i, "Cloud White"],
  [/\bLIGHT GOLD\b/i, "Light Gold"],
  [/\bSOFT PINK\b/i, "Soft Pink"],
  [/\bDEEP BLUE\b/i, "Deep Blue"],
  [/\bMIST BLUE\b/i, "Mist Blue"],
  [/\bNIGHT SKY\b/i, "Night Sky"],
  [/\bSTAR WHITE\b/i, "Star White"],
  [/\bSKY BLUE\b/i, "Sky Blue"],
  [/\bSPACE GR(?:E|A)Y\b/i, "Space Gray"],
  [/\bSPACE BLACK\b/i, "Space Black"],
  [/\bROSE GOLD\b/i, "Rose Gold"],
  [/\bJET BLACK\b/i, "Jet Black"],
  [/\bDARK TEAL\b/i, "Dark Teal"],
  [/\bSAGE GREEN\b/i, "Sage Green"],
  [/\bALPINE GREEN\b/i, "Alpine Green"],
  [/\bSIERRA BLUE\b/i, "Sierra Blue"],
  [/\bPACIFIC BLUE\b/i, "Pacific Blue"],
  [/\bDEEP PURPLE\b/i, "Deep Purple"],
  [/\(PRODUCT\)RED/i, "(PRODUCT)RED"],
  [/\bULTRAMARINE\b/i, "Ultramarine"],
  [/\bSTARLIGHT\b/i, "Starlight"],
  [/\bMIDNIGHT\b/i, "Midnight"],
  [/\bGRAPHITE\b/i, "Graphite"],
  [/\bBURGUNDY\b/i, "Burgundy"],
  [/\bGLACIER\b/i, "Glacier"],
  [/\bNATURAL\b/i, "Natural"],
  [/\bLAVENDER\b/i, "Lavender"],
  [/\bSILVER\b/i, "Silver"],
  [/\bGOLD\b/i, "Gold"],
  [/\bBLUE\b/i, "Blue"],
  [/\bPINK\b/i, "Pink"],
  [/\bPURPLE\b/i, "Purple"],
  [/\bGREEN\b/i, "Green"],
  [/\bSAGE\b/i, "Sage"],
  [/\bTEAL\b/i, "Teal"],
  [/\bYELLOW\b/i, "Yellow"],
  [/\bORANGE\b/i, "Orange"],
  [/\bBLACK\b/i, "Black"],
  [/\bWHITE\b/i, "White"],
  [/\bCITRUS\b/i, "Citrus"],
  [/\bINDIGO\b/i, "Indigo"],
  [/\bBLUSH\b/i, "Blush"],
  [/\bRED\b/i, "Red"],
];

const SAP_COLOR_TOKENS: Array<[RegExp, string]> = [
  [/\bSPG\b|\bSPG(?=\/)/i, "Space Gray"],
  [/\bSPB\b|\bSPB(?=\/)/i, "Space Black"],
  [/\bSLV\b|\bSLV(?=\/)/i, "Silver"],
  [/\bMDN\b|\bMDN(?=\/)/i, "Midnight"],
  [/\bSTL\b|\bSTL(?=\/)/i, "Starlight"],
  [/\bSTAR\b/i, "Starlight"],
  [/\bGLD\b|\bGLD(?=\/)/i, "Gold"],
  [/\bSKY\b|\bSKY(?=\/)/i, "Sky Blue"],
  [/\bCIT\b|\bCIT(?=\/)/i, "Citrus"],
  [/\bBLS\b|\bBLS(?=\/)/i, "Blush"],
  [/\bIND(?=\/)/i, "Indigo"],
  [/\bGRY\b|\bGRY(?=\/)/i, "Space Gray"],
  [/\bPUR\b|\bPUR(?=\/)/i, "Purple"],
  [/\bBLU\b|\bBLU(?=\/)/i, "Blue"],
  [/\bPNK\b|\bPNK(?=\/)/i, "Pink"],
  [/\bGRN\b|\bGRN(?=\/)/i, "Green"],
  // Kode 2 huruf SAP pada MacBook / iPad (mis. MBA 15 SG/M2, MBP 14 SB/M4, IMAC 24 BL/M3)
  [/\bSB(?=\/|\s|$)/i, "Space Black"],
  [/\bSG(?=\/|\s|$)/i, "Space Gray"],
  [/\bSL(?=\/|\s|$)/i, "Silver"],
  [/\bST(?=\/|\s|$)/i, "Starlight"],
  [/\bMD(?=\/|\s|$)/i, "Midnight"],
  [/\bBL(?=\/|\s|$)/i, "Blue"],
];

function normalizeSapColorName(rawColor: string): string {
  const c = String(rawColor || "").trim();
  if (!c || c === "-") return "";
  const map: Record<string, string> = {
    SPG: "Space Gray",
    SG: "Space Gray",
    GRY: "Space Gray",
    "SPACE GREY": "Space Gray",
    "SPACE GRAY": "Space Gray",
    SPB: "Space Black",
    SB: "Space Black",
    "SPACE BLACK": "Space Black",
    SLV: "Silver",
    SL: "Silver",
    SILVER: "Silver",
    MDN: "Midnight",
    MD: "Midnight",
    MIDNIGHT: "Midnight",
    STL: "Starlight",
    STAR: "Starlight",
    ST: "Starlight",
    STARLIGHT: "Starlight",
    SKY: "Sky Blue",
    "SKY BLUE": "Sky Blue",
    GLD: "Gold",
    GOLD: "Gold",
    CIT: "Citrus",
    CITRUS: "Citrus",
    BLS: "Blush",
    BLUSH: "Blush",
    IND: "Indigo",
    INDIGO: "Indigo",
    PUR: "Purple",
    PURPLE: "Purple",
    BLU: "Blue",
    BL: "Blue",
    BLUE: "Blue",
    PNK: "Pink",
    PINK: "Pink",
    GRN: "Green",
    GREEN: "Green",
    BLACK: "Black",
    WHITE: "White",
    BURGUNDY: "Burgundy",
    GLACIER: "Glacier",
    NATURAL: "Natural",
    ULTRAMARINE: "Ultramarine",
    TEAL: "Teal",
    "STAR WHITE": "Star White",
    "NIGHT SKY": "Night Sky",
    "COSMIC ORANGE": "Cosmic Orange",
    "DEEP BLUE": "Deep Blue",
    "MIST BLUE": "Mist Blue",
    "CLOUD WHITE": "Cloud White",
    "LIGHT GOLD": "Light Gold",
    "SOFT PINK": "Soft Pink",
    "BLACK TITANIUM": "Black Titanium",
    "WHITE TITANIUM": "White Titanium",
    "NATURAL TITANIUM": "Natural Titanium",
    "DESERT TITANIUM": "Desert Titanium",
    "JET BLACK": "Jet Black",
    "ROSE GOLD": "Rose Gold",
    SAGE: "Sage",
    LAVENDER: "Lavender",
    ORANGE: "Orange",
    YELLOW: "Yellow",
    CORAL: "Coral",
  };
  return map[c.toUpperCase().replace(/\s+/g, " ")] || c;
}

function extractWatchCaseAndBand(desc: string): {
  caseColor: string;
  bandLabel: string;
} {
  const cleaned = desc
    .replace(/-(IND25|IND|ID\s*\d*|PAC|SOA)\b.*$/i, "")
    .replace(/\b20\d{2}\b/g, "")
    .trim();

  // Tangkap pola setelah ukuran case (38..49[MM]): contoh "40 S AL S SB SM GPS", "49 NT TI LB ALP M", "46 SG AL NB SB ML GPS"
  const afterSizeMatch = cleaned.match(
    /\b(?:38|40|41|42|44|45|46|49)(?:\s*MM)?\s+(.+)$/i
  );
  const tail = (afterSizeMatch ? afterSizeMatch[1] : cleaned)
    .replace(/\b(GPS\s*\+?\s*CEL(?:LULAR)?|GPS|CELLULAR)\b/gi, "")
    .trim();

  let caseColor = "";
  let bandTail = tail;

  const isUltra = /\bULTRA\b/i.test(cleaned);
  const tiMatch = tail.match(
    /^(BLACK|BK|NATURAL|NT|N|SLATE|SLV|SL|GOLD|GLD)\s+(?:TI(?:TANIUM)?|T)\b(.*)$/i
  );
  if (tiMatch) {
    const code = tiMatch[1].toUpperCase();
    caseColor =
      code === "BLACK" || code === "BK"
        ? "Black Titanium"
        : code === "NT" || code === "N" || code === "NATURAL"
        ? "Natural Titanium"
        : code === "SL" || code === "SLV" || code === "SLATE"
        ? "Slate Titanium"
        : "Gold Titanium";
    bandTail = tiMatch[2].trim();
  } else {
    const alMatch = tail.match(
      /^(JET\s+BLACK|SPACE\s+BLACK|SPACE\s+GR[AE]Y|ROSE\s+GOLD|STARLIGHT|MIDNIGHT|SILVER|GOLD|JB|RG|SG|LG|DB|SB|SI|SL|STAR|ST|MI|MD|S|M|N)\s+(?:AL|SS)\b(.*)$/i
    );
    if (alMatch) {
      const code = alMatch[1].toUpperCase().replace(/\s+/g, " ");
      const alMap: Record<string, string> = {
        "JET BLACK": "Jet Black",
        JB: "Jet Black",
        "SPACE BLACK": "Space Black",
        SB: "Space Black",
        "SPACE GRAY": "Space Gray",
        "SPACE GREY": "Space Gray",
        SG: "Space Gray",
        "ROSE GOLD": "Rose Gold",
        RG: "Rose Gold",
        STARLIGHT: "Starlight",
        STAR: "Starlight",
        ST: "Starlight",
        S: "Starlight",
        MIDNIGHT: "Midnight",
        MI: "Midnight",
        MD: "Midnight",
        M: "Midnight",
        N: "Midnight",
        SILVER: "Silver",
        SI: "Silver",
        SL: "Silver",
        GOLD: "Gold",
        LG: "Light Gold",
        DB: "Deep Blue",
      };
      caseColor = alMap[code] || alMatch[1];
      bandTail = alMatch[2].trim();
    } else if (/^TI\b/i.test(tail)) {
      caseColor = "Titanium";
      bandTail = tail.replace(/^TI\b/i, "").trim();
    }
  }

  // Rapikan deskripsi band & ukuran strap (mis. "S SB SM", "BK OB", "NT TML S", "DSR AL M")
  let bandLabel = "";
  if (bandTail) {
    const tokens = bandTail.split(/\s+/).filter(Boolean);
    const bandColorMap: Record<string, string> = {
      BK: "Black",
      S: "Starlight",
      ST: "Starlight",
      M: "Midnight",
      MI: "Midnight",
      MD: "Midnight",
      N: "Ink",
      NT: "Natural",
      NB: "Navy",
      DB: "Deep Blue",
      LB: "Light Blue",
      BLU: "Blue",
      BC: "Blue",
      BB: "Blue",
      WB: "Winter Blue",
      OLIV: "Olive",
      OL: "Olive",
      PF: "Pride/Fluoro",
      INDG: "Indigo",
      DSR: "Desert",
      TRN: "Terra",
      BRG: "Burgundy",
      BR: "Brown",
      DG: "Dark Green",
      SB: "Sport Band",
      SL: "Sport Loop",
      SP: "Sport Band",
      OB: "Ocean Band",
      ALP: "Alpine Loop",
      AL: isUltra ? "Alpine Loop" : "",
      TL: "Trail Loop",
      TML: "Milanese Loop",
      ML: "Milanese Loop",
      SM: "S/M",
    };
    const sizeTokens = new Set(["SM", "ML", "S", "M", "L"]);
    const bandTypes = new Set(
      isUltra ? ["SB", "SL", "SP", "OB", "ALP", "AL", "TL", "TML"] : ["SB", "SL", "SP", "OB", "ALP", "TL", "TML"]
    );

    let sizeStr = "";
    let typeStr = "";
    const colorParts: string[] = [];

    for (let idx = 0; idx < tokens.length; idx++) {
      const tk = tokens[idx].toUpperCase();
      const isLast = idx === tokens.length - 1;
      if (isLast && (tk === "SM" || tk === "ML" || tk === "S" || tk === "M" || tk === "L")) {
        sizeStr = tk === "SM" ? "S/M" : tk === "ML" ? "M/L" : tk;
        continue;
      }
      if (!typeStr && (bandTypes.has(tk) || (tk === "ML" && !isLast))) {
        typeStr = bandColorMap[tk] || tk;
        continue;
      }
      if (!sizeTokens.has(tk) || idx === 0) {
        const mapped = bandColorMap[tk];
        if (mapped === "") continue;
        colorParts.push(mapped || tk);
      }
    }

    const combinedBand = [colorParts.join(" "), typeStr, sizeStr ? `(${sizeStr})` : ""]
      .filter(Boolean)
      .join(" ");
    bandLabel = combinedBand || bandTail;
  }

  return { caseColor, bandLabel };
}

export function extractDeviceColor(raw: any, desc: string, lob?: AppleLobCategory): string {
  if (lob === "Apple Watch") {
    const watch = extractWatchCaseAndBand(desc);
    if (watch.caseColor) return watch.caseColor;
  }

  const explicitColor = normalizeSapColorName(
    String(raw?.Warna ?? raw?.Color ?? raw?.warna ?? raw?.color ?? "")
  );
  if (explicitColor) return explicitColor;

  const cleanedDesc = desc.replace(/-(IND25|IND|ID\s*\d*|PAC|SOA)\b/gi, "");
  for (const [re, label] of MULTI_COLORS) {
    if (re.test(cleanedDesc)) return label;
  }
  for (const [re, label] of SAP_COLOR_TOKENS) {
    if (re.test(cleanedDesc)) return label;
  }
  return "";
}

export function extractDeviceStorageSpec(raw: any, desc: string, lob: AppleLobCategory): string {
  const ramSsd = desc.match(
    /\b(8|16|18|24|32|36|48|64|96|128|192)(?:GB?)?\s*\/\s*(128G?B?|256G?B?|512G?B?|1TB?|2TB?|4TB?|8TB?)\b/i
  );
  if (ramSsd) {
    const ram = `${ramSsd[1]}GB`;
    const ssdRaw = ramSsd[2].toUpperCase();
    const ssd = /^([1248])T$/.test(ssdRaw)
      ? `${ssdRaw.slice(0, 1)}TB`
      : /^(\d+)G$/.test(ssdRaw)
      ? `${ssdRaw.slice(0, -1)}GB`
      : /^(\d+)$/.test(ssdRaw)
      ? `${ssdRaw}GB`
      : ssdRaw;
    return `${ram}/${ssd}`;
  }

  if (lob === "Apple Watch") {
    const mm = desc.match(/\b(38|40|41|42|44|45|46|49)(?:\s*MM)?\b/i);
    if (mm) return `${mm[1]}mm`;
  }

  const cap = desc.match(/\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB)\b/i);
  if (cap) return cap[1].toUpperCase();

  if (lob === "iPad" || lob === "MacBook") {
    const compactTb = desc.match(/\b([1248])T\b/i);
    if (compactTb) return `${compactTb[1]}TB`;
    const compactGb = desc.match(/\b(64|128|256|512)G?\b/i);
    if (compactGb) return `${compactGb[1]}GB`;
  }

  const explicitStorage = String(raw?.Storage ?? raw?.storage ?? "").trim();
  if (
    explicitStorage &&
    explicitStorage !== "-" &&
    explicitStorage !== "Standard" &&
    /(GB|TB|MM)$/i.test(explicitStorage)
  ) {
    return explicitStorage;
  }
  return "";
}

export function extractCascadeDeviceTypeLabel(
  rawModel: string,
  lob: AppleLobCategory,
  isUpgrade: boolean,
  rawSeries = "",
  rawChip = ""
): string {
  const stripped = String(rawModel || "")
    .replace(/-(IND25|IND|ID\s*\d*|PAC|SOA)\b/gi, "")
    .trim();
  if (!stripped) return String(rawSeries || "Perangkat Apple").trim();

  const upperWithSeries = `${stripped} ${rawSeries} ${rawChip}`.toUpperCase();

  if (lob === "iPad" && /\bIPAD\s*AIR\b/.test(upperWithSeries) && isUpgrade) {
    const size = /\b13\b/.test(upperWithSeries) ? '13"' : '11"';
    const chipM = upperWithSeries.match(/\b(M[3-9])\b/);
    return `iPad Air ${size} (${chipM ? chipM[1] : "M3"})`;
  }

  if (isUpgrade) {
    return cleanUpgradeModelGroupName(stripped, lob);
  }

  if (lob === "iPhone") {
    return cleanUpgradeModelGroupName(
      stripDeviceNoiseTokens(stripped).replace(
        /\bSE\s*(?:2|3|GEN\s*[23])?\b/i,
        (m) => m.toUpperCase()
      ),
      "iPhone"
    );
  }

  if (lob === "iPad") {
    if (/\bIPAD\s*PRO\b/.test(upperWithSeries)) {
      const size = /\b13\b/.test(upperWithSeries)
        ? '13"'
        : /\b12\.9\b/.test(upperWithSeries)
        ? '12.9"'
        : '11"';
      let chip = upperWithSeries.match(/\b(M[1-9])\b/)?.[1] || "";
      if (!chip) {
        if (/\b2022\b|\b6TH\b|\b5TH\b/.test(upperWithSeries)) chip = "M2";
        else if (/\b2021\b|\b3RD\b/.test(upperWithSeries)) chip = "M1";
        else chip = "M4";
      }
      return `iPad Pro ${size} (${chip})`;
    }
    if (/\bIPAD\s*AIR\b/.test(upperWithSeries)) {
      const isGen5 = /\b5TH\b|\bGEN\s*5\b|\bM1\b/.test(upperWithSeries);
      const size = /\b13\b/.test(upperWithSeries)
        ? '13"'
        : isGen5 || /\b10\.9\b/.test(upperWithSeries)
        ? '10.9"'
        : '11"';
      let chip = upperWithSeries.match(/\b(M[1-9])\b/)?.[1] || "";
      if (!chip) {
        chip = isGen5 ? "M1" : /\b-PAC\b/i.test(rawModel) ? "M2" : "M3";
      }
      return `iPad Air ${size} (${chip})`;
    }
    if (/\bIPAD\s*MINI\b/.test(upperWithSeries)) {
      const gen = upperWithSeries.match(/\b(?:MINI|GEN)\s*([5-9])\b/);
      return gen ? `iPad mini (Gen ${gen[1]})` : "iPad mini";
    }
    const gen = upperWithSeries.match(/\b(\d+)(?:TH|RD|ND)\b|\bGEN\s*(\d+)\b/);
    const gNum = gen ? gen[1] || gen[2] : "";
    return gNum ? `iPad (Gen ${gNum})` : "iPad";
  }

  if (lob === "MacBook") {
    if (/\bIMAC\b/.test(upperWithSeries)) return 'iMac 24"';
    if (/\bMAC\s*MINI\b/.test(upperWithSeries)) return "Mac mini";
    if (/\bMAC\s*STUDIO\b/.test(upperWithSeries)) return "Mac Studio";
    if (/\bSTUDIO\s*DISPLAY\b/.test(upperWithSeries)) return "Studio Display";
    const chipRaw = stripped.toUpperCase().match(/\b(M[1-9])(?:\s*\/\s*|\s+)?(MAX|PRO|ULTRA)?\b/) ||
      upperWithSeries.match(/\b(M[1-9])(?:\s*\/\s*|\s+)?(MAX|PRO|ULTRA)?\b/);
    let chipLbl = chipRaw
      ? `${chipRaw[1]}${
          chipRaw[2]
            ? ` ${chipRaw[2].charAt(0)}${chipRaw[2].slice(1).toLowerCase()}`
            : ""
        }`
      : "";
    if (!chipLbl && /\bMBA\s*13\.3\b|\b7C\s*GPU\b/i.test(upperWithSeries)) chipLbl = "M1";
    else if (!chipLbl && /\bMBA\s*13\.6\b/i.test(upperWithSeries)) chipLbl = "M2";

    if (/\bMBA\b|\bMACBOOK\s*AIR\b/.test(upperWithSeries)) {
      const size = /\b15(?:\.3)?\b/.test(upperWithSeries) ? '15"' : '13"';
      return chipLbl ? `MacBook Air ${size} (${chipLbl})` : `MacBook Air ${size}`;
    }
    if (/\bMBP\b|\bMACBOOK\s*PRO\b/.test(upperWithSeries)) {
      const size = /\b16(?:\.2)?\b/.test(upperWithSeries)
        ? '16"'
        : /\b14(?:\.2)?\b/.test(upperWithSeries)
        ? '14"'
        : '13"';
      return chipLbl ? `MacBook Pro ${size} (${chipLbl})` : `MacBook Pro ${size}`;
    }
  }

  if (lob === "Apple Watch") {
    const ultraM = upperWithSeries.match(/\bULTRA\s*([1-9])\b/);
    if (ultraM) return `Apple Watch Ultra ${ultraM[1]}`;
    const seM = upperWithSeries.match(/\bSE\s*([1-9])\b/);
    if (seM) return `Apple Watch SE (Gen ${seM[1]})`;
    if (/\bSE\b/.test(upperWithSeries)) {
      return /\b(ST|STAR|MI|INK|LG|DN|BC|IND|SOA)\b/i.test(rawModel)
        ? "Apple Watch SE (Gen 2)"
        : "Apple Watch SE (Gen 1)";
    }
    const sMatch = upperWithSeries.match(/\b(?:SERIES|WATCH|S)\s*(\d+)\b/);
    if (sMatch) return `Apple Watch Series ${sMatch[1]}`;
  }

  if (lob === "AirPods") {
    if (/\bAIRPODS\s*MAX\b/.test(upperWithSeries)) return "AirPods Max";
    const proM = upperWithSeries.match(/\bAIRPODS\s*PRO\s*([1-9])\b/);
    if (proM) return `AirPods Pro ${proM[1]}`;
    if (/\bAIRPODS\s*PRO\b/.test(upperWithSeries)) return "AirPods Pro";
    const gMatch = upperWithSeries.match(/\bAIRPODS\s*([1-9])\b/);
    if (gMatch) return `AirPods ${gMatch[1]}`;
  }

  return cleanUpgradeModelGroupName(stripped, lob);
}

export function normalizeDevicesForCascade(rawList: any[]): CascadingDeviceProduct[] {
  if (!Array.isArray(rawList)) return [];
  const seenSku = new Set<string>();
  const out: CascadingDeviceProduct[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const d = rawList[i];
    if (!d || typeof d !== "object") continue;

    const sku = String(d.SAP_Article ?? d.SKU ?? d.sku ?? d.Device_ID ?? "").trim();
    const rawModel = String(d.Model_Varian ?? d.Model ?? d.model ?? d.Seri_Keluarga ?? sku).trim();
    const rawSeries = String(d.Seri_Keluarga ?? d.Series ?? "").trim();
    const rawChip = String(d.Chipset_AI ?? d.Chip ?? "").trim();
    const price = Number(d.Harga_SRP_Promo ?? d.Promo ?? d.MSRP_Normal ?? d.SRP ?? 0) || 0;
    const normalPrice = Number(d.MSRP_Normal ?? d.SRP ?? price) || price;
    if (!sku || !rawModel || price <= 0) continue;
    if (seenSku.has(sku.toUpperCase())) continue;
    seenSku.add(sku.toUpperCase());

    const rawLob = String(d.Kategori ?? d.LOB_Kategori ?? d.LOB ?? "");
    const detected = normalizeAppleLob(rawLob, rawModel);
    if (detected === "Other") continue;

    const eligibility = classifyDeviceEligibility({
      id: String(d.Device_ID || sku),
      sku,
      lob: detected,
      model: rawModel,
      variant: String(d.Storage || ""),
      chip: rawChip,
      year: d.Tahun_Rilis ?? d.Year,
    });
    const isUpgradeActive = eligibility === "upgrade";

    const deviceType = extractCascadeDeviceTypeLabel(
      rawModel,
      detected,
      isUpgradeActive,
      rawSeries,
      rawChip
    );
    const storage = extractDeviceStorageSpec(d, rawModel, detected);
    const color = extractDeviceColor(d, rawModel, detected);

    const extras: string[] = [];
    if (detected === "iPad") {
      if (/\bCEL(?:LULAR)?\b|\bCL\b|\b5G\b/i.test(rawModel)) {
        extras.push("Wi-Fi + Cellular");
      } else if (/\bWI-?FI\b|\bWF\b/i.test(rawModel)) {
        extras.push("Wi-Fi");
      }
      if (/NANO-?GLASS/i.test(rawModel)) {
        extras.push("Nano-Glass");
      }
    }
    if (detected === "MacBook") {
      if (/\/NT\b|NANO-?TEX/i.test(rawModel)) {
        extras.push("Nano-Texture");
      }
      const gpuChip = rawModel.match(/\b(M\d+\s*(?:PRO|MAX|ULTRA)?)\b/i);
      if (gpuChip && /MBP|MACBOOK PRO|MAC STUDIO|MAC MINI/i.test(rawModel)) {
        const cLabel = gpuChip[1].toUpperCase().replace(/\s+/g, " ");
        if (/PRO|MAX|ULTRA/.test(cLabel)) extras.push(cLabel);
      }
    }
    if (detected === "Apple Watch") {
      const watchDetail = extractWatchCaseAndBand(rawModel);
      if (watchDetail.bandLabel) {
        extras.push(watchDetail.bandLabel);
      }
      if (/\bGPS\s*\+?\s*CEL|CELLULAR\b/i.test(rawModel)) extras.push("GPS + Cellular");
      else if (/\bGPS\b/i.test(rawModel)) extras.push("GPS");
    }

    const parts = [color, storage, ...extras].filter(Boolean);
    const variantLabel =
      parts.length > 0
        ? parts.join(" • ")
        : rawModel !== deviceType
        ? rawModel
        : "Standar";

    out.push({
      id: String(d.Device_ID || sku),
      sku,
      lob: detected,
      deviceType,
      variantLabel,
      storage: storage || "-",
      color: color || "-",
      price,
      normalPrice,
      isUpgradeActive,
      raw: d,
    });
  }

  return out;
}

export function getCascadingDeviceLobs(items: CascadingDeviceProduct[]): AppleLobCategory[] {
  const present = new Set(items.map((i) => i.lob));
  return ORDERED_LOBS.filter((l) => present.has(l));
}

export function getCascadingDeviceTypes(
  items: CascadingDeviceProduct[],
  selectedLob: string
): string[] {
  if (!selectedLob) return [];
  const best = new Map<string, CascadingDeviceProduct>();
  const selection = (item: CascadingDeviceProduct) => ({
    ...item.raw, Kategori: item.lob, Model_Varian: item.deviceType,
    Seri_Keluarga: [item.raw?.Model_Varian,item.raw?.Seri_Keluarga].filter(Boolean).join(" "),
  });
  for (const item of items) {
    if (item.lob !== selectedLob) continue;
    const previous=best.get(item.deviceType);
    if (!previous || compareMasterDeviceSelections(selection(item), selection(previous))<0) best.set(item.deviceType,item);
  }
  return [...best.values()].sort((a,b)=>compareMasterDeviceSelections(selection(a),selection(b))).map(x=>x.deviceType);
}

export function getCascadingDeviceVariants(
  items: CascadingDeviceProduct[],
  selectedLob: string,
  selectedType: string
): CascadingDeviceProduct[] {
  if (!selectedLob || !selectedType) return [];
  return items
    .filter((i) => i.lob === selectedLob && i.deviceType === selectedType)
    .sort((a, b) => {
      if (a.price !== b.price) return a.price - b.price;
      return a.variantLabel.localeCompare(b.variantLabel, "id");
    });
}

/**
 * Menyederhanakan label varian di bawah dropdown Model agar hanya menampilkan
 * Warna & Kapasitas Penyimpanan (tanpa mengulang nama seri model yang sudah ada di dropdown utama).
 */
export function extractVariantColorAndStorage(params: {
  rawModelName: string;
  groupModelName?: string;
  storage?: string;
  color?: string;
  lob: AppleLobCategory;
}): { color: string; storage: string } {
  const { rawModelName, groupModelName = "", lob } = params;
  const rawStorage = extractDeviceStorageSpec({ Storage: params.storage }, rawModelName, lob);
  const rawColor = extractDeviceColor({ Warna: params.color }, rawModelName, lob);

  const formattedStorage = rawStorage
    ? rawStorage.replace(/^(\d+)(GB|TB)$/i, "$1 $2")
    : "";

  const extras: string[] = [];
  if (lob === "iPad") {
    if (/\bCEL(?:LULAR)?\b|\bCL\b|\b5G\b/i.test(rawModelName)) extras.push("Cellular");
  } else if (lob === "Apple Watch") {
    const watch = extractWatchCaseAndBand(rawModelName);
    if (watch.bandLabel) extras.push(watch.bandLabel);
  }

  let storageLabel = [formattedStorage, ...extras].filter(Boolean).join(" • ");
  if (!storageLabel) {
    const fallbackStorage = String(params.storage || "").trim();
    if (
      fallbackStorage &&
      fallbackStorage !== "-" &&
      fallbackStorage !== "Standard" &&
      fallbackStorage !== "Standar" &&
      fallbackStorage !== "Legacy"
    ) {
      storageLabel = fallbackStorage;
    } else if (lob === "AirPods" && groupModelName) {
      const escaped = groupModelName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const tail = rawModelName
        .replace(new RegExp(escaped, "i"), "")
        .replace(/^[\s\-•]+|[\s\-•]+$/g, "")
        .trim();
      storageLabel = tail || "Standar";
    } else {
      storageLabel = "Standar";
    }
  }

  return {
    color: rawColor || "Standar",
    storage: storageLabel,
  };
}

export function formatSimplifiedVariantLabel(params: {
  rawModelName: string;
  groupModelName?: string;
  storage?: string;
  color?: string;
  lob: AppleLobCategory;
}): string {
  const { rawModelName, groupModelName = "", lob } = params;
  const storage = extractDeviceStorageSpec({ Storage: params.storage }, rawModelName, lob);
  const color = extractDeviceColor({ Warna: params.color }, rawModelName, lob);

  const formattedStorage = storage
    ? storage.replace(/^(\d+)(GB|TB)$/i, "$1 $2")
    : "";

  const extras: string[] = [];
  if (lob === "iPad") {
    if (/\bCEL(?:LULAR)?\b|\bCL\b|\b5G\b/i.test(rawModelName)) extras.push("Cellular");
  } else if (lob === "Apple Watch") {
    const watch = extractWatchCaseAndBand(rawModelName);
    if (watch.bandLabel) extras.push(watch.bandLabel);
  }

  const parts = [color, formattedStorage, ...extras].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(" — ");
  }

  // Jika tidak ada warna/storage terdeteksi, hapus prefix nama model agar tidak duplikat
  if (groupModelName) {
    const escaped = groupModelName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = rawModelName
      .replace(new RegExp(escaped, "i"), "")
      .replace(/^[\s\-•]+|[\s\-•]+$/g, "")
      .trim();
    if (stripped) return stripped;
  }

  const fallbackStorage = String(params.storage || "").trim();
  if (fallbackStorage && fallbackStorage !== "-" && fallbackStorage !== "Standard") {
    return fallbackStorage;
  }
  return "Standar";
}

export interface FocusedDeviceContext {
  lob: AppleLobCategory | string;
  model: string;
  sku?: string;
  price?: number;
}

export function extractFocusedSeriesQueries(ctx: FocusedDeviceContext): {
  exactPhrase: string;
  seriesPhrase: string;
  lobTerms: string[];
} {
  const cleanModel = String(ctx.model || "")
    .replace(/\b\d+\s*(?:GB|TB|MM)\b/gi, " ")
    .replace(/\((?:[^)]+)\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const lower = cleanModel.toLowerCase();
  let seriesPhrase = lower;

  const iphoneMatch = lower.match(/\biphone\s*(1[4-9]e?|air|se)\b/i);
  if (iphoneMatch) {
    seriesPhrase = `iphone ${iphoneMatch[1].toLowerCase()}`;
  } else {
    const ipadMatch = lower.match(/\bipad\s*(pro|air|mini)?\b/i);
    if (ipadMatch) {
      seriesPhrase = `ipad${ipadMatch[1] ? ` ${ipadMatch[1].toLowerCase()}` : ""}`;
    } else {
      const macMatch = lower.match(/\bmacbook\s*(neo|air|pro)?\b/i);
      if (macMatch) {
        seriesPhrase = `macbook${macMatch[1] ? ` ${macMatch[1].toLowerCase()}` : ""}`;
      } else {
        const watchMatch = lower.match(/\b(?:apple\s*)?watch\s*(ultra|series\s*\d+|se)?\b/i);
        if (watchMatch) {
          seriesPhrase = `watch${watchMatch[1] ? ` ${watchMatch[1].toLowerCase()}` : ""}`;
        } else if (/\bairpods\b/i.test(lower)) {
          seriesPhrase = "airpods";
        }
      }
    }
  }

  const normLob = String(ctx.lob || "").toLowerCase();
  const lobTerms: string[] = [];
  if (normLob.includes("iphone") || lower.includes("iphone")) lobTerms.push("iphone");
  else if (normLob.includes("ipad") || lower.includes("ipad")) lobTerms.push("ipad");
  else if (normLob.includes("mac") || lower.includes("mac")) lobTerms.push("macbook", "mac");
  else if (normLob.includes("watch") || lower.includes("watch")) lobTerms.push("watch", "apple watch");
  else if (normLob.includes("airpods") || lower.includes("airpods")) lobTerms.push("airpods");

  return {
    exactPhrase: lower,
    seriesPhrase: seriesPhrase.trim(),
    lobTerms,
  };
}

export function filterAccessoriesForFocusedDevice<
  T extends {
    namaProduk?: string;
    kompatibilitas?: string;
    kategori?: string;
    brand?: string;
    varian?: string;
  }
>(
  items: T[],
  ctx: FocusedDeviceContext | null | undefined
): { filtered: T[]; matchedBy: "exact" | "series" | "lob" | "none" } {
  if (!ctx || !ctx.model || !Array.isArray(items) || items.length === 0) {
    return { filtered: items || [], matchedBy: "none" };
  }

  const { exactPhrase, seriesPhrase, lobTerms } = extractFocusedSeriesQueries(ctx);
  const haystack = (item: T) =>
    `${item.kompatibilitas || ""} ${item.namaProduk || ""} ${item.varian || ""} ${item.kategori || ""}`.toLowerCase();

  if (exactPhrase) {
    const exactMatches = items.filter((item) => haystack(item).includes(exactPhrase));
    if (exactMatches.length > 0) {
      return { filtered: exactMatches, matchedBy: "exact" };
    }
  }

  if (seriesPhrase && seriesPhrase !== exactPhrase) {
    const seriesMatches = items.filter((item) => haystack(item).includes(seriesPhrase));
    if (seriesMatches.length > 0) {
      return { filtered: seriesMatches, matchedBy: "series" };
    }
  }

  if (lobTerms.length > 0) {
    const lobMatches = items.filter((item) => {
      const text = haystack(item);
      return lobTerms.some((t) => text.includes(t));
    });
    if (lobMatches.length > 0) {
      return { filtered: lobMatches, matchedBy: "lob" };
    }
  }

  return { filtered: items, matchedBy: "none" };
}



