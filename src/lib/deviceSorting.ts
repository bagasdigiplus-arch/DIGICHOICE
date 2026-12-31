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
    if (/\b(?:IPHONE|IP)\s*DUO\b/.test(upper)) return [100, 100, 0];
    if (/\b(?:IPHONE|IP)\s*AIR\b/.test(upper)) return [17, 70, 0];
    if (/\bSE\s*\(?\s*(?:GEN\s*)?3\b|\bSE\s*2022\b/.test(upper)) return [12, 95, 0];
    if (/\bSE\s*\(?\s*(?:GEN\s*)?2\b|\bSE\s*2020\b/.test(upper)) return [10, 95, 0];
    if (/\bIPHONE\s*XS\s*MAX\b/.test(upper)) return [10, 80, 0];
    if (/\bIPHONE\s*XS\b/.test(upper)) return [10, 70, 0];
    if (/\bIPHONE\s*XR\b/.test(upper)) return [10, 60, 0];
    if (/\bIPHONE\s*X\b/.test(upper)) return [10, 50, 0];
    if (/\bSE\b/.test(upper)) return [6, 90, 0];

    const numMatch = upper.match(/\b(?:IPHONE|IP)\s*(\d{1,2})(E)?\b/);
    if (numMatch) {
      const gen = Number(numMatch[1]);
      const isE = Boolean(numMatch[2]);
      let tier = 50;
      if (isE || /\bMINI\b/.test(upper)) tier = 40;
      else if (/\bPRO\s*MAX\b|\bPM\b/.test(upper)) tier = 90;
      else if (/\bPRO\b/.test(upper)) tier = 80;
      else if (/\bAIR\b/.test(upper)) tier = 70;
      else if (/\bPLUS\b/.test(upper)) tier = 60;
      return [gen, tier, 0];
    }
    return [0, 0, 0];
  }

  if (lob === "iPad") {
    let chipRank = 50;
    const miniGen = upper.match(/\bMINI\s*(?:\(?\s*GEN\s*)?(\d+)\b/);
    const mChip = upper.match(/\bM([1-9])\b/);
    if (mChip) {
      const n = Number(mChip[1]);
      chipRank = n >= 5 ? 500 : n === 4 ? 400 : n === 3 ? 300 : n === 2 ? 200 : 150;
    } else if (miniGen && Number(miniGen[1]) >= 8) {
      chipRank = 140 + (Number(miniGen[1])-7)*10;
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

// Used for the product pickers only, not upgrade eligibility or recommendations.
type DeviceSelection = {
  Kategori?: string; Model_Varian?: string; Seri_Keluarga?: string;
  Chipset_AI?: string; Tahun_Rilis?: string|number; SAP_Article?: string;
  Device_ID?: string; Harga_SRP_Promo?: number; Storage?: string; Warna?: string;
};
type AccessorySelection = {
  Nama_Produk?: string; namaProduk?: string; Merek?: string; brand?: string;
  SAP_Article?: string; sku?: string; Acc_ID?: string; Varian?: string; varian?: string;
  Kompatibilitas_Segmen?: string; kompatibilitas?: string;
  Tahun_Rilis?: string|number; Release_Date?: string; Tanggal_Rilis?: string;
};
const pickerLobs = ["iPhone", "iPad", "MacBook", "Apple Watch", "AirPods"] as const;
const pickerCollator = new Intl.Collator("id", {numeric:true, sensitivity:"base"});
const lexical = (a:unknown,b:unknown) => pickerCollator.compare(String(a??""), String(b??"")) || (String(a??"") < String(b??"") ? -1 : String(a??"") > String(b??"") ? 1 : 0);
function releaseYear(value: unknown): number {
  const match=String(value??"").trim().match(/^(19\d{2}|20\d{2})(?:[-/](?:0?[1-9]|1[0-2])(?:[-/](?:0?[1-9]|[12]\d|3[01]))?)?$/);
  return match ? Number(match[1]) : 0;
}
function pickerLob(d: DeviceSelection): AppleLobCategory|undefined {
  const s=String(d.Kategori??"");
  const exact=pickerLobs.find(l=>l.toLowerCase()===s.trim().toLowerCase());
  if(exact) return exact;
  const t=String(d.Model_Varian??"").toUpperCase();
  if(/\bIPHONE\b/.test(t))return "iPhone";
  if(/\bIPAD\b/.test(t))return "iPad";
  if(/\b(?:MACBOOK|MBA|MBP|MBN|IMAC|MAC MINI|MAC STUDIO|STUDIO DISPLAY)\b/.test(t))return "MacBook";
  if(/\b(?:WATCH|AWU[1-9]|AW SE)\b/.test(t))return "Apple Watch";
  if(/\bAIRPODS\b/.test(t))return "AirPods";
}
function selectionText(d: DeviceSelection): string {
  // Only use the first model chip, not feature descriptions that compare a competing chip.
  const name = [d.Model_Varian,d.Seri_Keluarga].filter(Boolean).join(" ");
  const chip=String(d.Chipset_AI??"").match(/^\s*(?:APPLE\s+)?(M\d+(?:\s*(?:PRO|MAX|ULTRA))?|A\d+(?:\s*PRO)?)/i)?.[1];
  return [name,chip].filter(Boolean).join(" ");
}
// Known series chronology for the selection flow. A generation label is stronger
// evidence than the sheet's catch-all "2022 / Legacy" release-year formula.
function deviceSelectionEra(label:string,lob:AppleLobCategory,rank:number):number {
  const u=label.toUpperCase();
  const m=Number(u.match(/\bM([1-9])\b/)?.[1]||0);
  if(lob==="iPad"){
    const explicitYear=u.match(/\b20(?:1[6-9]|2[0-9])\b/)?.[0];
    if(explicitYear)return Number(explicitYear);
    const mini=Number(u.match(/\bMINI\s*(?:\(?\s*GEN\s*)?(\d+)\b/)?.[1]||0);
    if(mini>=8)return 2026+(mini-8);
    if(/\bIPAD\s*AIR\s*5TH\b/.test(u))return 2022;
    if(/\bIPAD\s*PRO\b/.test(u)&&m)return ({1:2021,2:2022,3:2023,4:2024,5:2025,6:2026} as Record<number,number>)[m]||0;
    if(/\bIPAD\s*AIR\b/.test(u)&&m)return ({1:2022,2:2024,3:2025,4:2026,5:2027} as Record<number,number>)[m]||0;
    if(rank===140)return 2024;
    if(rank===130)return 2025;
    if(rank===120)return 2021;
    if(rank===110)return 2022;
    if(rank===100)return 2021;
    if(rank===90)return 2020;
    if(rank===80)return 2019;
    if(rank===70)return 2018;
  }
  return 0;
}
function selectionTuple(d:DeviceSelection,lob:AppleLobCategory):number[]{
  const label=selectionText(d);
  const rank=getDeviceSortTuple(label,lob);
  if(lob==="MacBook"&&/\b(?:MACBOOK\s*NEO|MBN)\b/i.test(label))rank[0]=50;
  if(lob==="MacBook"&&/\bMBA\s*13\.3\b/i.test(label)&&rank[0]===5)rank[0]=11;
  // iPad lines have differing release cadence. Known chip+line chronology precedes
  // raw chip strength; otherwise use the supplied year, if non-placeholder.
  if(lob==="iPad")return [releaseYear(d.Tahun_Rilis)||deviceSelectionEra(label,lob,rank[0]),...rank];
  return [...rank,releaseYear(d.Tahun_Rilis)];
}
export function compareMasterDeviceSelections(a: DeviceSelection,b: DeviceSelection): number {
  const la=pickerLob(a),lb=pickerLob(b);
  const ai=la?pickerLobs.indexOf(la):99,bi=lb?pickerLobs.indexOf(lb):99;
  if(ai!==bi)return ai-bi;
  if(la&&lb){
    const ta=selectionTuple(a,la),tb=selectionTuple(b,lb);
    for(let i=0;i<ta.length;i++)if(ta[i]!==tb[i])return tb[i]-ta[i];
  }
  return lexical(a.Model_Varian,b.Model_Varian)||lexical(a.Storage,b.Storage)||lexical(a.Warna,b.Warna)||lexical(a.SAP_Article||a.Device_ID,b.SAP_Article||b.Device_ID);
}
function explicitAccessoryDate(a:AccessorySelection): number {
  const val=String(a.Release_Date||a.Tanggal_Rilis||a.Tahun_Rilis||"").trim();
  const y=releaseYear(val);
  if(!y)return 0;
  const parts=val.split(/[-/]/).map(Number);
  return y*10000+(parts[1]||0)*100+(parts[2]||0);
}
function accessoryCompatibility(a:AccessorySelection): [number,number,number,number] {
  // Compatibility is not a release date. Recognize explicit device families only;
  // wattage, cable version, model codes and capacity never count as age.
  const t=[a.Nama_Produk??a.namaProduk,a.Kompatibilitas_Segmen??a.kompatibilitas].filter(Boolean).join(" ").toUpperCase();
  let phone=0;
  if(/\b(?:IPHONE|IP)\s*DUO\b/.test(t))phone=100;
  for(const hit of t.matchAll(/\b(?:IPHONE|IP)\s*(\d{1,2})(?:E)?\b/g)){
    const n=Number(hit[1]);if(n>=6&&n<=30)phone=Math.max(n,phone);
  }
  if(/\b(?:IPHONE|IP)\s*AIR\b/.test(t))phone=Math.max(17,phone);
  if(phone)return [0,phone,0,0];
  const families:AppleLobCategory[]=["iPad","MacBook","Apple Watch","AirPods"];
  const patterns=[/\bIPAD\b/,/\b(?:MACBOOK|MBA|MBP|MBN)\b/,/\b(?:APPLE WATCH|WATCH SERIES|WATCH ULTRA|WATCH SE)\b/,/\bAIRPODS\b/];
  for(let i=0;i<families.length;i++){
    if(patterns[i].test(t)){
      const [x,y,z]=getDeviceSortTuple(t,families[i]);
      return [i+1,x,y,z];
    }
  }
  return [99,0,0,0];
}
export function compareMasterAccessorySelections(a:AccessorySelection,b:AccessorySelection):number {
  const d=explicitAccessoryDate(b)-explicitAccessoryDate(a);if(d)return d;
  const ca=accessoryCompatibility(a),cb=accessoryCompatibility(b);
  if(ca[0]!==cb[0])return ca[0]-cb[0];
  for(let i=1;i<ca.length;i++)if(ca[i]!==cb[i])return cb[i]-ca[i];
  return lexical(a.Nama_Produk??a.namaProduk,b.Nama_Produk??b.namaProduk)||lexical(a.Merek??a.brand,b.Merek??b.brand)||lexical(a.Varian??a.varian,b.Varian??b.varian)||lexical(a.SAP_Article||a.sku||a.Acc_ID,b.SAP_Article||b.sku||b.Acc_ID);
}
