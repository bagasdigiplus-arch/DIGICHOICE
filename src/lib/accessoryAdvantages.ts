// Snapshot comes only from Master Database, tab 14. Keunggulan Brand Aksesoris
// (read 28 December 2026). The private read-only backend can refresh this dataset.
export type AdvantageRow = [brand: string, groups: string, type: string, series: string, description: string, technology: string];
export type AdvantageMatch = { level: "series" | "category"; label: string; points: string[] };
export type AdvantageInput = { brand: string; category: string; name: string };
const clean = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();
const key = (value: string) => clean(value).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const brandKey = (value: string) => key(value).replace(/ /g, "");
const featureStart = /^(?:dan\s+|serta\s+)?(?:fitur|teknologi|dukungan|proteksi|perlindungan|kompatibilitas|daya tahan|baterai|pengisian|kontrol|material|lapisan|desain|driver|profil suara|sertifikasi|indikator|distribusi|pemantauan|sistem|speaker|mikrofon|output|transfer data|peredam bising|Active Noise|Adaptive Audio|Personalized Spatial|Adaptive Transparency|MagSafe Charging|chip H\d+|dilengkapi|mendukung|dirancang|garansi|aktivasi garansi|hybrid shockproof|magnetik|kontrol sentuh|kualitas suara|mikrofon|bodi|bingkai|resistensi|ketahanan|konektivitas|kabel|port|tata letak|sudut|manajemen|konektor|busa memori|permukaan|sensor|efisiensi|ukuran|penyangga|engsel|trackpad|install cover|respons|pemasangan|kompartemen|bantalan|pilihan warna|panjang|pengait|tombol|bagian belakang|tekstu[r]?|kejernihan|dual|multi.port|bumper|penahan|kanal|ruang|sinkronisasi|pembaruan|penyimpanan|dukungan|penguatan|daya|fitur|tahan|ringan|presisi|senyap|nyaman|fleksibel|anti.silau|anti.sidik|konversi|bentuk|layar|kickstand|lini|seri|bingkai|berat)\b/i;

/** Turn descriptive text into concise bullets without splitting decimal numbers, parentheses,
 * device/model lists, capacity ranges or dropping any qualifying words. */
export function normalizeBenefitPoints(description: string, technology = ""): string[] {
  // Owner-approved concise wording for the exact Ibacks copy in Master Database.
  if (key(description) === key("Casing magnetik bening kristal dan hybrid shockproof yang presisi untuk perangkat Apple dengan aktivasi garansi resmi online.")) {
    return ["Casing magnetik kristal", "Hybrid shockproof yang presisi", "Aktivasi garansi resmi online"];
  }
  const parts: string[] = [];
  const cap = (value: string) => {
    const p = clean(value).replace(/^(?:[-*•]|\d+[.)])\s*/, "").replace(/^(?:dan|serta|dengan)\s+/i, "")
      .replace(/^(?:dilengkapi dengan|dirancang untuk|menghadirkan|menawarkan)\s+/i, "").replace(/[.;]$/, "").trim();
    return p ? p[0].toUpperCase() + p.slice(1) : "";
  };
  // The Master Database now stores authored bullet lists. Respect individual
  // lines rather than splitting an already-reviewed point a second time.
  if (/^\s*(?:•|[-*]\s+|\d+[.)]\s+)/m.test(description)) {
    return Array.from(new Set(description.split(/[\r\n]+/).map(cap).filter(Boolean)));
  }
  for (const paragraph of description.split(/[\r\n•]+/)) {
    const line = clean(paragraph).replace(/^(?:[-*•]\s*|\d+[.)]\s+)/, "");
    if (!line) continue;
    let start = 0, depth = 0;
    for (let i=0;i<line.length;i++) {
      const char = line[i];
      if (char === "(" || char === "[") depth++;
      if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
      if (depth !== 0) continue;
      const after = line.slice(i+1).trimStart();
      const conjunction = char === " " ? line.slice(i).match(/^\s+(dan|serta|dengan)\s+/i) : null;
      const before = line.slice(start,i).trim();
      // Keep short product nouns joined to their feature and do not break
      // device lists, qualifications, wattage ranges or parenthesized specs.
      const independent = conjunction && featureStart.test(line.slice(i+conjunction[0].length)) && before.split(/\s+/).length >= 3;
      const clause = independent || (char === "," && featureStart.test(after)) || char === ";" || (char === "." && /^\s+[A-Z]/.test(line.slice(i+1,i+4)) && !/[A-Z]\.[A-Z]$/.test(line.slice(0,i+1)));
      if (!clause || !before) continue;
      parts.push(cap(before));
      if (independent && conjunction) i += conjunction[0].length - 1;
      start=i+1;
    }
    if (line.slice(start).trim()) parts.push(cap(line.slice(start)));
  }
  // The technology/series column is reference metadata, not an additional
  // benefit; don't repeat it next to the concise sales bullet points.
  if (!parts.some(Boolean) && technology.trim() && technology.trim() !== "-") parts.push(cap(technology));
  const seen = new Set<string>();
  return parts.filter(p=>{const k=key(p);if(!k||seen.has(k))return false;seen.add(k);return true;});
}

/** Validate and reduce the exact six-column private response before any use. */
export function validateAdvantageRows(input: unknown): AdvantageRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 3000) return null;
  const rows: AdvantageRow[] = [];
  for (const value of input) {
    if (!Array.isArray(value) || value.length !== 6 || value.some(v=>typeof v !== "string" || v.length > 2000)) return null;
    const row = value.map((v,i) => i===4 ? v.normalize("NFKC").split(/[\r\n]+/).map(clean).filter(Boolean).join("\n") : clean(v)) as AdvantageRow;
    if (!row[0] || !row[1] || !row[2] || !row[4]) return null;
    rows.push(row);
  }
  return rows;
}
function categoryGroup(category: string, name: string, brand: string): string {
  const c = key(category), n = key(name), b=brandKey(brand);
  // Certain source categories are broad or incorrect. Strong product-name evidence takes
  // precedence only for known brands/families; never infer active audio from an AirPods case.
  if (b==="APPLECAREPLUS") {
    if (/\b(?:AIRPODS|HEADPHONES|BEATS|AUDIO)\b/.test(n)) return "PROTEKSI AUDIO AIRPODS";
    for (const product of ["IPHONE","IPAD","MAC","APPLE WATCH"]) {
      if(n.includes(product))return "PROTEKSI "+product;
    }
    return "PROTEKSI";
  }
  if(b==="UNIQ"&&/\bCASESTUDI\b/.test(n))return ""; // master brand conflict; no cross-brand substitution
  if(b==="ELAGO"&&/\b(?:EARBUDS? HOOK|EAR HOOKS?)\b/.test(n))return "EAR HOOK";
  if(b==="STM"&&/\bMAGADAPTER\b/.test(n))return "MAGNETIC RING";
  if(b==="QCY"&&/\b(?:MELOBUDS|T31)\b/.test(n))return "EARPHONE";
  if(b==="PHILIPS"&&/\b(?:TAE\d+|HEADSET NECKBAND)\b/.test(n))return "EARPHONE";
  if(b==="MONOCOZZI"&&/\b(?:ROPE PHONE STRAP|PHONE STRAP)\b/.test(n))return "CROSSBODY";
  if(b==="UGREEN"&&/\bUSB C TO C\b/.test(n))return "CONNECTOR";
  if(b==="SONY"&&/\bTWS\b/.test(n))return "EARPHONE";
  if (c === "POWER CABLE" || c === "ADAPTER KABEL" || c === "ADAPTER AND CABLE") {
    if (/\b(?:POWER ?BANK|PB\d*(?:MAH)?)\b/.test(n)||b==="ANKER"&&/\bPOWERCORE\b/.test(n)||b==="AELEMENTS"&&/\bVIONTA\b/.test(n)||b==="STM"&&/\bPOWERKICK\b/.test(n)||b==="MICROPACK"&&/\bPOWERWAVE\w*\b/.test(n)&&/\b(?:\d+MAH|\d+ MAH)\b/.test(n)) return "POWERBANK";
    if (/\b(?:POWERLINE\w*|POWERHUB|CABLE|HUB|MULTIPORT|USB ADAPTER|DONGLE)\b/.test(n)) return "CONNECTOR";
    if (/\b(?:POCKET TRAVEL ADAPTER|POWERMOTOR PRO 2|CHARGER|CHARGING STATION|POWER ADAPTER|POWERPORT|GAN|WIRELESS CHARGING)\b/.test(n)||/\bADAPTER\b/.test(n)&&/\b\d+ ?W\b/.test(n)) return "CHARGER";
    if (/\bADAPTER\b/.test(n)&&/\b(?:USB C|LIGHTNING|DIGITAL AV|VGA)\b/.test(n)) return "CONNECTOR";
    return "";
  }
  if (c === "AUDIO" || c === "AUDIO AIRPODS") {
    if (/AIRPODS/.test(n)&&["AULUMU","CASESTUDI","ELAGO","ITSKIN","KEYBUDZ","MONOCOZZI","RAPTIC","UNIQ","ZAGG","MUTUALL","MICROPACK","IBACKS","OTTERBOX"].includes(b))return "CASE";
    if (/\b(?:IN EAR|EAR ?PHONES?|EARBUDS?|EARPODS|TWS)\b/.test(n)||/\bTRUE WIRELESS (?:HEADPHONES?|EARPHONES?)\b/.test(n))return "EARPHONE";
    if (/\b(?:HEAD ?PHONES?|OVER EAR|AIRPODS MAX)\b/.test(n))return "HEADPHONE";
    if (/\bAIRPODS\b/.test(n))return "EARPHONE";
    if (/\bSPEAKER\b/.test(n))return "SPEAKER";
    return "";
  }
  if(c==="CASING PROTECTION"){
    if(/\bSLEEVE\b/.test(n))return "SLEEVE";
    if(/\b(?:BAGS?|BACKPACK|TRAVEL ORGANIZER)\b/.test(n))return "BAGS";
    if(b==="UNIQ"&&/\bMONOS\b/.test(n))return "BAND";
    if(/\b(?:CASE|CASING|COVER|FOLIO|BALANCEFOLIO|MAGCASE|AWCASE|BUMPER|MODUO)\b/.test(n)||/\b(?:PRO2CASE|44CASE)\b/.test(n)||b==="CASESTUDI"&&/\b(?:ROVER|IP DUO|AIRPODS(?:PRO)?)\b/.test(n))return "CASE";
  }
  if(c==="CASING PROTECTION"||c==="SCREEN PROTECTOR"||c==="SCREEN LENS PROTECTOR"){
    if (/\b(?:LENS|CAMERA PROTECTOR|BACK SCREEN|REAR GLASS)\b/.test(n)) return "BACK SCREEN";
    if (/\b(?:SCREEN PROTECTOR|TEMPERED GLASS|FRONT SCREEN|PRIVACY GLASS|SCREEN GUARD)\b/.test(n)) return "FRONT SCREEN";
    return c === "SCREEN PROTECTOR" ? "FRONT SCREEN" : "";
  }
  if (c==="CONNECTOR CABLE"||c==="CABLE"||c==="CONNECTOR HUB") return "CONNECTOR";
  if (c==="WATCH BAND"||c==="APPLE WATCH BAND"||c==="APPLE WATCH STRAP") return "BAND";
  if (c==="POWER ADAPTER"||c==="CHARGER POWER ADAPTER") return "CHARGER";
  if (c==="POWER BANK") return "POWERBANK";
  if (c==="EARPHONE BUDS"||c==="EARPHONES"||c==="BUDS"||c==="TWS") return "EARPHONE";
  if (c==="HEADPHONES") return "HEADPHONE";
  if (c==="SPEAKERS") return "SPEAKER";
  if (c==="CASE CASING")return "CASE";
  if (c==="STAND") return "STANDING";
  if (c==="STORAGE") return "MEMORY";
  if (c==="CASING") return "CASE";
  if (c==="BAG") return "BAGS";
  return c;
}
const phrase = (value: string) => " "+key(value).replace(/\bACTIVE NOISE CANCELLATION\b/g,"ANC").replace(/\bWITH\b/g,"").replace(/\s+/g," ").trim()+" ";
function matchScore(row: AdvantageRow, productName: string): number {
  if (!row[3]) return 0;
  if(brandKey(row[0])==="ANKER"&&key(row[2])==="ANKER POWERCORE MAGNETIC"&&!/\b(?:MAGNETIC|MAGSAFE|MAGNETIK)\b/.test(key(productName)))return 0;
  if(brandKey(row[0])==="QCY"&&key(row[3])==="MELOBUDS HT ANC"&&/\b(?:MELOBUDS NEO|T31)\b/.test(key(productName)))return 0;
  if(brandKey(row[0])==="QCY"&&key(row[3])==="H3"&&/\bH3 PRO\b/.test(key(productName)))return 0;
  const product=phrase(brandKey(row[0])==="ANKER"?productName.replace(/PowerLine(?=I{2,3}\b)/gi,"PowerLine "):productName);
  const brand=phrase(row[0]).trim();
  // Only whole, explicit source series names. Never match common words such as
  // "case", "USB-C", "series" or a brand token on its own.
  const alternatives=[row[3],row[2],...row[3].split("/"),...row[2].split("/")];
  const candidates=new Set<string>();
  for (const alternative of alternatives) {
    let value=phrase(alternative).trim().replace(/\bSERIES\b/g,"").trim();
    if(value.startsWith(brand+" "))value=value.slice(brand.length+1).trim();
    value=value.replace(/\s+/g," ");
    if ((value.length<3&&!(brandKey(row[0])==="QCY"&&value==="H3"&&key(row[3])==="H3"))||/^(?:CASE|CASING|CABLE|CHARGER|POWERBANK|USB C|HEADPHONE|EARPHONE|STAND|SLEEVE|ADAPTER|BAND|MAGSAFE|PD|GAN|\d+W|\d+K|STANDARD|OTHER|APPLE)$/.test(value)) continue;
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
    const group=categoryGroup(category,name,brand);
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
