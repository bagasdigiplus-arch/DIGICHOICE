import type { AppleLobCategory } from "@/types/ascg";

/**
 * Menghapus warna, kapasitas storage, konektivitas/region, tahun rilis, dan tag (Legacy)
 * sehingga tersisa token nama tipe perangkat yang bersih.
 */
export function stripDeviceNoiseTokens(raw: string): string {
  return String(raw || "")
    .replace(/\s*•\s*Rilis\s*\d{4}/gi, "")
    .replace(/\(\s*Legacy\s*\)/gi, "")
    .replace(/\s*—\s*Apple\s+Lompati\s+M\d+/gi, "")
    .replace(/\s*—\s*(?:Lightning(?:\s*&\s*USB-C)?|USB-C)/gi, "")
    .replace(/\(\s*PRODUCT\s*\)\s*RED|\bPRODUCT\s*\(?\s*RED\s*\)?/gi, "")
    .replace(/-(?:IND25|IND|ZA\/A|PA\/A|ID\/A|MY\/A|SG\/A|PAC|SOA|CIT|ID\s*\d*)\b/gi, "")
    .replace(/\b\d+\s*(?:GB|TB)\b/gi, "")
    .replace(/\b(?:8|16|18|24|32|36|48|64|96|128|192)G?\s*\/\s*(?:128|256|512|1T|2T|4T|8T)G?B?\b/gi, "")
    .replace(/\b(?:128|256|512)G\b|\b[1248]T\b/gi, "")
    .replace(/\b(?:NANO-?GLASS|NT)\b/gi, "")
    .replace(
      /\b(BLACK TITANIUM|WHITE TITANIUM|NATURAL TITANIUM|DESERT TITANIUM|BLUE TITANIUM|COSMIC ORANGE|CLOUD WHITE|LIGHT GOLD|SOFT PINK|DEEP BLUE|MIST BLUE|NIGHT SKY|STAR WHITE|SKY BLUE|SPACE GRAY|SPACE GREY|SPACE BLACK|ROSE GOLD|JET BLACK|DARK TEAL|SAGE GREEN|ALPINE GREEN|SIERRA BLUE|PACIFIC BLUE|DEEP PURPLE|SP BLK|BLK|SLV|SPG|SPB|GRY|MDN|STL|GLD|BLU|PNK|PUR|GRN|TITANIUM|BLACK|WHITE|PINK|RED|BLUE|GREEN|PURPLE|YELLOW|ORANGE|CORAL|SILVER|GOLD|GRAPHITE|MIDNIGHT|STARLIGHT|ULTRAMARINE|TEAL|SAGE|LAVENDER|BLUSH|CITRUS|INDIGO|BURGUNDY|GLACIER)\b/gi,
      ""
    )
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s*[-/]+\s*$/g, "")
    .trim();
}

export function getDeviceSortTuple(
  modelName: string,
  lob: AppleLobCategory
): [number, number, number] {
  const upper = String(modelName || "").toUpperCase();

  if (lob === "iPhone") {
    if (/\bIPHONE\s*AIR\b/.test(upper)) return [17, 70, 0];
    if (/\bSE\s*\(?\s*(?:GEN\s*)?3\b|\bSE\s*2022\b/.test(upper)) return [12, 95, 0];
    if (/\bSE\s*\(?\s*(?:GEN\s*)?2\b|\bSE\s*2020\b/.test(upper)) return [10, 95, 0];
    if (/\bIPHONE\s*XS\s*MAX\b/.test(upper)) return [10, 80, 0];
    if (/\bIPHONE\s*XS\b/.test(upper)) return [10, 70, 0];
    if (/\bIPHONE\s*XR\b/.test(upper)) return [10, 60, 0];
    if (/\bIPHONE\s*X\b/.test(upper)) return [10, 50, 0];
    if (/\bSE\b/.test(upper)) return [6, 90, 0];

    const numMatch = upper.match(/\bIPHONE\s*(\d{1,2})(E)?\b/);
    if (numMatch) {
      const gen = Number(numMatch[1]);
      const isE = Boolean(numMatch[2]);
      let tier = 50;
      if (isE || /\bMINI\b/.test(upper)) tier = 40;
      else if (/\bPRO\s*MAX\b/.test(upper)) tier = 90;
      else if (/\bPRO\b/.test(upper)) tier = 80;
      else if (/\bAIR\b/.test(upper)) tier = 70;
      else if (/\bPLUS\b/.test(upper)) tier = 60;
      return [gen, tier, 0];
    }
    return [0, 0, 0];
  }

  if (lob === "iPad") {
    let chipRank = 50;
    const mChip = upper.match(/\bM([1-9])\b/);
    if (mChip) {
      const n = Number(mChip[1]);
      chipRank = n >= 5 ? 500 : n === 4 ? 400 : n === 3 ? 300 : n === 2 ? 200 : 150;
    } else if (/\bA17\s*PRO\b|\bMINI\s*(?:\(?\s*GEN\s*)?7\b/.test(upper)) {
      chipRank = 140;
    } else if (/\bA16\b|\bGEN\s*11\b|\b11TH\b/.test(upper)) {
      chipRank = 130;
    } else if (/\bA15\b|\bMINI\s*(?:\(?\s*GEN\s*)?6\b/.test(upper)) {
      chipRank = 120;
    } else if (/\bA14\b|\bGEN\s*10\b|\b10TH\b|\bAIR\s*(?:4|GEN\s*4)\b/.test(upper)) {
      chipRank = 110;
    } else if (/\bA13\b|\bGEN\s*9\b|\b9TH\b/.test(upper)) {
      chipRank = 100;
    } else if (/\bA12\b|\bGEN\s*8\b|\b8TH\b|\bMINI\s*(?:\(?\s*GEN\s*)?5\b|\bAIR\s*(?:3|GEN\s*3)\b/.test(upper)) {
      chipRank = 90;
    } else if (/\bA10\b|\bGEN\s*7\b|\b7TH\b/.test(upper)) {
      chipRank = 80;
    } else if (/\bGEN\s*6\b|\b6TH\b/.test(upper)) {
      chipRank = 70;
    } else if (/\bGEN\s*(\d+)\b/.test(upper)) {
      const gm = upper.match(/\bGEN\s*(\d+)\b/);
      chipRank = 50 + (gm ? Number(gm[1]) : 0);
    }

    let screenRank = 109;
    if (/\b13(?:\.0)?["\s-]|&\s*13/.test(upper)) screenRank = 130;
    else if (/\b12\.9\b/.test(upper)) screenRank = 129;
    else if (/\b11(?:\.0)?["\s-]|11-INCH\b/.test(upper)) screenRank = 110;
    else if (/\b10\.9\b/.test(upper)) screenRank = 109;
    else if (/\b10\.5\b/.test(upper)) screenRank = 105;
    else if (/\b10\.2\b/.test(upper)) screenRank = 102;
    else if (/\b9\.7\b/.test(upper)) screenRank = 97;
    else if (/\bMINI\b|\b8\.3\b/.test(upper)) screenRank = 83;
    else if (/\b7\.9\b/.test(upper)) screenRank = 79;

    const lineRank = /\bPRO\b/.test(upper)
      ? 30
      : /\bAIR\b/.test(upper)
      ? 20
      : /\bMINI\b/.test(upper)
      ? 10
      : 15;

    return [chipRank, screenRank, lineRank];
  }

  if (lob === "MacBook") {
    let chipRank = 5;
    if (/\bMACBOOK\s*NEO\b|\bMBN\b/.test(upper)) {
      chipRank = 35; // Posisi Neo (Entry 2026) di bawah jajaran M4/M5 dan di atas M3 ke bawah
    } else {
      const mMatch = upper.match(/\bM([1-9])(?:\s*\/\s*|\s+)?(ULTRA|MAX|PRO)?\b/);
      if (mMatch) {
        const gen = Number(mMatch[1]);
        const tierRaw = (mMatch[2] || "").toUpperCase();
        const tier =
          tierRaw === "ULTRA"
            ? 4
            : tierRaw === "MAX"
            ? 3
            : tierRaw === "PRO"
            ? 2
            : 1;
        chipRank = gen * 10 + tier;
      } else if (/\bINTEL\b|\bCORE\s*I[3579]\b/.test(upper)) {
        chipRank = 5;
      }
    }

    let screenRank = 130;
    if (/\b16(?:\.2)?\b/.test(upper)) screenRank = 160;
    else if (/\b15(?:\.3)?\b/.test(upper)) screenRank = 150;
    else if (/\b14(?:\.2)?\b/.test(upper)) screenRank = 140;
    else if (/\b13(?:\.[036])?\b/.test(upper)) screenRank = 130;

    const lineRank = /\bMACBOOK\s*PRO\b|\bMBP\b/.test(upper)
      ? 30
      : /\bMACBOOK\s*AIR\b|\bMBA\b/.test(upper)
      ? 20
      : 10;

    return [chipRank, screenRank, lineRank];
  }

  if (lob === "Apple Watch") {
    if (/\bULTRA\s*4\b/.test(upper)) return [160, 0, 0];
    if (/\bSERIES\s*12\b|\bWATCH\s*12\b/.test(upper)) return [150, 0, 0];
    if (/\bULTRA\s*3\b/.test(upper)) return [140, 0, 0];
    if (/\bSERIES\s*11\b|\bWATCH\s*11\b/.test(upper)) return [130, 0, 0];
    if (/\bSE\s*(?:\(?\s*GEN\s*)?3\b|\bSE3\b/.test(upper)) return [120, 0, 0];
    if (/\bSERIES\s*10\b|\bWATCH\s*10\b/.test(upper)) return [110, 0, 0];
    if (/\bULTRA\s*2\b/.test(upper)) return [100, 0, 0];
    if (/\bSERIES\s*9\b|\bWATCH\s*9\b|\bS9\b/.test(upper)) return [90, 0, 0];
    if (/\bULTRA\b/.test(upper)) return [80, 0, 0];
    if (/\bSERIES\s*8\b|\bWATCH\s*8\b|\bS8\b/.test(upper)) return [70, 0, 0];
    if (/\bSE\s*(?:\(?\s*GEN\s*)?2\b|\bSE2\b/.test(upper)) return [60, 0, 0];
    if (/\bSERIES\s*7\b|\bWATCH\s*7\b|\bS7\b/.test(upper)) return [50, 0, 0];
    if (/\bSERIES\s*6\b|\bWATCH\s*6\b|\bS6\b/.test(upper)) return [40, 0, 0];
    if (/\bSE\b/.test(upper)) return [30, 0, 0];
    if (/\bSERIES\s*5\b|\bWATCH\s*5\b|\bS5\b/.test(upper)) return [20, 0, 0];
    const sMatch = upper.match(/\b(?:SERIES|WATCH|S)\s*(\d+)\b/);
    if (sMatch) return [10 + Number(sMatch[1]), 0, 0];
    return [0, 0, 0];
  }

  // AirPods: Pro 3 -> 5 -> Max Gen 2 -> 4 -> Pro 2 -> 3 -> Max Gen 1 -> 2 -> 1
  if (/\bAIRPODS\s*PRO\s*3\b/.test(upper)) return [100, 0, 0];
  if (/\bAIRPODS\s*5\b/.test(upper)) {
    return [90, /WIRELESS|ANC|\(WC\)/i.test(upper) ? 2 : 1, 0];
  }
  if (/\bAIRPODS\s*MAX\b/.test(upper)) {
    const isGen2 = /\b(?:GEN\s*2|USB-C|USBC|2)\b/.test(upper);
    return [isGen2 ? 80 : 40, 0, 0];
  }
  if (/\bAIRPODS\s*4\b/.test(upper)) {
    return [70, /ANC|NOISE/i.test(upper) ? 2 : 1, 0];
  }
  if (/\bAIRPODS\s*PRO\b/.test(upper)) {
    if (/\b(?:GEN\s*2|2)\b/.test(upper)) return [60, 0, 0];
    return [35, 0, 0];
  }
  if (/\bAIRPODS\s*(?:\(?\s*GEN\s*)?3\b/.test(upper)) return [50, 0, 0];
  if (/\bAIRPODS\s*(?:\(?\s*GEN\s*)?2\b/.test(upper)) return [30, 0, 0];
  if (/\bAIRPODS\s*(?:\(?\s*GEN\s*)?1\b/.test(upper)) return [20, 0, 0];
  return [10, 0, 0];
}

export function compareDeviceModelsDescending(
  modelA: string,
  modelB: string,
  lob: AppleLobCategory
): number {
  const [a1, a2, a3] = getDeviceSortTuple(modelA, lob);
  const [b1, b2, b3] = getDeviceSortTuple(modelB, lob);
  if (a1 !== b1) return b1 - a1;
  if (a2 !== b2) return b2 - a2;
  if (a3 !== b3) return b3 - a3;
  return String(modelA || "").localeCompare(String(modelB || ""), "id");
}
