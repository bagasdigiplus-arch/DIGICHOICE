// Snapshot comes only from Master Database, tab 14. Keunggulan Brand Aksesoris
// (read 28 December 2026). The private read-only backend can refresh this dataset.
export type AdvantageRow = [brand: string, groups: string, type: string, series: string, description: string, technology: string];
export type AdvantageMatch = { level: "series" | "category"; label: string; points: string[] };
export type AdvantageInput = { brand: string; category: string; name: string };
const clean = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();
const key = (value: string) => clean(value).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const brandKey = (value: string) => key(value).replace(/ /g, "");
const featureStart = /^(?:dan\s+|serta\s+)?(?:fitur|teknologi|dukungan|proteksi|perlindungan|kompatibilitas|daya tahan|baterai|pengisian|kontrol|material|lapisan|desain|driver|profil suara|sertifikasi|indikator|distribusi|pemantauan|sistem|speaker|mikrofon|output|transfer data|peredam bising|Active Noise|Adaptive Audio|Personalized Spatial|Adaptive Transparency|MagSafe Charging|chip H\d+|dilengkapi|mendukung|dirancang)\b/i;

/** Turn descriptive text into concise bullets without splitting decimal numbers, parentheses,
 * device/model lists, capacity ranges or dropping any qualifying words. */
export function normalizeBenefitPoints(description: string, technology = ""): string[] {
  const parts: string[] = [];
  const cap = (value: string) => { const p = clean(value).replace(/^(?:dan|serta)\s+/i, ""); return p ? p[0].toUpperCase() + p.slice(1) : ""; };
  for (const paragraph of description.split(/[\r\n•]+/)) {
    const line = clean(paragraph);
    if (!line) continue;
    let start = 0, depth = 0;
    for (let i=0;i<line.length;i++) {
      const char = line[i];
      if (char === "(" || char === "[") depth++;
      if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
      if (depth !== 0) continue;
      const after = line.slice(i+1).trimStart();
      const clause = (char === "," && featureStart.test(after)) || char === ";" || (char === "." && /\s+[A-Z]/.test(line.slice(i+1,i+4)) && !/[A-Z]\.[A-Z]$/.test(line.slice(0,i+1)));
      if (!clause) continue;
      const before = line.slice(start,i);
      // A separator inside a device list should stay intact.
      if (!before.trim()) continue;
      parts.push(cap(before));
      start=i+1;
    }
    if (line.slice(start).trim()) parts.push(cap(line.slice(start)));
  }
  const tech = clean(technology);
  if (tech && tech !== "-" && !parts.some(p=>key(p)===key(tech))) {
    // A separate bullet labels technology/series from the source; it isn't a new claim.
    parts.push("Teknologi / seri: " + tech);
  }
  return Array.from(new Set(parts.filter(Boolean)));
}

/** Validate and reduce the exact six-column private response before any use. */
export function validateAdvantageRows(input: unknown): AdvantageRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 3000) return null;
  const rows: AdvantageRow[] = [];
  for (const value of input) {
    if (!Array.isArray(value) || value.length !== 6 || value.some(v=>typeof v !== "string" || v.length > 2000)) return null;
    const row = value.map(clean) as AdvantageRow;
    if (!row[0] || !row[1] || !row[2] || !row[4]) return null;
    rows.push(row);
  }
  return rows;
}
function categoryGroup(category: string, name: string): string {
  const c = key(category), n = key(name);
  if (c === "POWER CABLE" || c === "AUDIO" || c === "CASING PROTECTION" || c === "SCREEN PROTECTOR" || c === "SCREEN LENS PROTECTOR") {
    if (c === "POWER CABLE") {
      if (/\b(?:POWER ?BANK|PB|POWERCORE|VIONTA)\b/.test(n)) return "POWERBANK";
      if (/\b(?:CHARGER|CHARGING STATION|POWER ADAPTER|POWERPORT|GA[N]?|WIRELESS CHARGING)\b/.test(n)) return "CHARGER";
      if (/\b(?:CABLE|HUB|USB ADAPTER|DONGLE)\b/.test(n)) return "CONNECTOR";
    }
    if (c === "AUDIO") {
      if (/\b(?:HEAD ?PHONE|OVER EAR|AIRPODS MAX)\b/.test(n)) return "HEADPHONE";
      if (/\b(?:EAR ?PHONE|EARBUDS|EARPODS|AIRPODS|TWS)\b/.test(n)) return "EARPHONE";
      if (/\bSPEAKER\b/.test(n)) return "SPEAKER";
    }
    if (c === "CASING PROTECTION" && /\b(?:CASE|CASING|COVER|FOLIO)\b/.test(n)) return "CASE";
    if (/\b(?:LENS|CAMERA PROTECTOR|BACK SCREEN|REAR GLASS)\b/.test(n)) return "BACK SCREEN";
    if (/\b(?:SCREEN PROTECTOR|TEMPERED GLASS|FRONT SCREEN|PRIVACY GLASS|SCREEN GUARD)\b/.test(n)) return "FRONT SCREEN";
    return c === "SCREEN PROTECTOR" ? "FRONT SCREEN" : "";
  }
  if (c==="CONNECTOR CABLE"||c==="CABLE"||c==="CONNECTOR HUB") return "CONNECTOR";
  if (c==="WATCH BAND") return "BAND";
  if (c==="STAND") return "STANDING";
  if (c==="STORAGE") return "MEMORY";
  if (c==="CASING") return "CASE";
  if (c==="BAG") return "BAGS";
  if (c==="PROTEKSI") {
    for (const product of ["IPHONE","IPAD","MAC","APPLE WATCH","AUDIO AIRPODS"]) {
      if (n.includes(product)||product==="AUDIO AIRPODS"&&/\bAIRPODS\b/.test(n)) return "PROTEKSI "+product;
    }
  }
  return c;
}
const phrase = (value: string) => " "+key(value).replace(/\bACTIVE NOISE CANCELLATION\b/g,"ANC").replace(/\bWITH\b/g,"").replace(/\s+/g," ").trim()+" ";
function matchScore(row: AdvantageRow, productName: string): number {
  if (!row[3]) return 0;
  const product=phrase(productName);
  const brand=phrase(row[0]).trim();
  // Only whole, explicit source series names. Never match common words such as
  // "case", "USB-C", "series" or a brand token on its own.
  const alternatives=[row[3],row[2],...row[3].split("/"),...row[2].split("/")];
  const candidates=new Set<string>();
  for (const alternative of alternatives) {
    let value=phrase(alternative).trim().replace(/\bSERIES\b/g,"").trim();
    if(value.startsWith(brand+" "))value=value.slice(brand.length+1).trim();
    value=value.replace(/\s+/g," ");
    if (value.length<3||/^(?:CASE|CASING|CABLE|CHARGER|POWERBANK|USB C|HEADPHONE|EARPHONE|STAND|SLEEVE|ADAPTER|BAND|MAGSAFE|PD|GAN|\d+W|\d+K|STANDARD|OTHER|APPLE)$/.test(value)) continue;
    candidates.add(value);
  }
  return Math.max(0,...Array.from(candidates,token=>product.includes(" "+token+" ")?token.length:0));
}
export function makeAccessoryAdvantagesLookup(rows: AdvantageRow[]) {
  const byBrandAndGroup=new Map<string,AdvantageRow[]>();
  for(const row of rows) for (const g of row[1].split(",")) {
    const k=brandKey(row[0])+":"+key(g);
    const group=byBrandAndGroup.get(k)||[];
    group.push(row); byBrandAndGroup.set(k,group);
  }
  return ({brand,category,name}:AdvantageInput):AdvantageMatch|null=>{
    const group=categoryGroup(category,name);
    if(!group)return null;
    const options=byBrandAndGroup.get(brandKey(brand)+":"+group)||[];
    if(!options.length)return null;
    const ranked=options.map(row=>({row,score:matchScore(row,name)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
    const uniqueSeries=ranked[0]&&(!ranked[1]||ranked[0].score>ranked[1].score||ranked[0].row[4]===ranked[1].row[4]);
    // For ambiguous or unmatched products, use only an explicitly generic brand/category row.
    const generics=options.filter(r=>!r[3]);
    const distinct=new Set(generics.map(r=>r[4]));
    const selected=uniqueSeries?ranked[0].row:distinct.size===1?generics[0]:null;
    if(!selected)return null;
    const points=normalizeBenefitPoints(selected[4],selected[5]);
    return points.length?{level:uniqueSeries?"series":"category",label:uniqueSeries?selected[2]:selected[0]+" · "+selected[2],points}:null;
  };
}
