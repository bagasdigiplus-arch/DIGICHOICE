// Snapshot comes only from Master Database, tab 14. Keunggulan Brand Aksesoris
// (read 28 December 2026). The private read-only backend can refresh this dataset.
export type AdvantageRow = [brand: string, groups: string, type: string, series: string, description: string, technology: string];
export type AdvantageMatch = { level: "series" | "category"; label: string; points: string[] };
export type AdvantageInput = { brand: string; category: string; name: string; sku?: string };
const clean = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();
const key = (value: string) => clean(value).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const brandKey = (value: string) => { const b=key(value).replace(/ /g, ""); return b==="MUTURAL"?"MUTUALL":b; };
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
// Sony's Master SKU contains explicit manufacturer model codes, even where display names are generic.
// Accept only previously verified model codes, known color/demo suffixes and matching product kind.
function sonySkuModel(brand:string,name:string,sku?:string):{group:string;model:string}|null|"conflict" {
  if(brandKey(brand)!=="SONY"||!sku)return null;
  const code=sku.trim().toUpperCase(), n=key(name);
  const known:Array<[RegExp,string,string,RegExp]>=[
    [/^SNYWF1000XM5(?:\/[BS])?(?:-D)?$/,"EARPHONE","WF-1000XM5",/\b(?:TWS|EARBUDS?|EARPHONE)\b/],
    [/^SNYWFC700N(?:\/[BGVW])?(?:-D)?$/,"EARPHONE","WF-C700N",/\b(?:TWS|EARBUDS?|EARPHONE)\b/],
    [/^SNYWH1000XM4C[BSV]?(?:-D)?$/,"HEADPHONE","WH-1000XM4C",/\bHEADPHONES?\b/],
    [/^SNYWH1000XM5(?:[LP]|\/[BS])?(?:-D)?$/,"HEADPHONE","WH-1000XM5",/\bHEADPHONES?\b/],
    [/^SNYWHCH720N(?:P|\/[BLW])?(?:-D)?$/,"HEADPHONE","WH-CH720N",/\bHEADPHONES?\b/],
    [/^SNYIEREX15C[BLPW]?(?:-D)?$/,"EARPHONE","IER-EX15C",/\bIN EAR\b/],
    [/^SNYULT900N(?:BK|WT)(?:-D)?$/,"HEADPHONE","ULT WEAR WH-ULT900N",/\bHEADPHONES?\b/],
    [/^SNYWIC100(?:\/[BCLW])?(?:-D)?$/,"EARPHONE","WI-C100",/\bIN EAR\b/],
    [/^SNYSRSULT10[BDHW]?(?:-D)?$/,"SPEAKER","ULT FIELD 1 SRS-ULT10",/\bSPEAKER\b/],
    [/^SNYSRSXB100(?:\/[BHDL])?(?:-D)?$/,"SPEAKER","SRS-XB100",/\bSPEAKER\b/]
  ];
  for(const [re,group,model,kind] of known) if(re.test(code)&&kind.test(n)){
    const modelKey=key(model).replace(/ /g,"");
    const explicit=n.replace(/ /g,"").match(/(?:WF|WH)1000XM[456]C?|WFC[57]00N|WHCH7[23]0N|IEREX15C|ULT900N|WIC100|SRSULT10|SRSXB100/);
    if(explicit&&!modelKey.includes(explicit[0]))return "conflict";
    return {group,model};
  }
  return null;
}
function categoryGroup(category: string, name: string, brand: string): string {
  const c = key(category), n = key(name), b=brandKey(brand);
  // Certain source categories are broad or incorrect. Strong product-name evidence takes
  // precedence only for known brands/families; never infer active audio from an AirPods case.
  if (b==="APPLECAREPLUS") {
    if(/^APP(?: |$)/.test(n)||/APPLECARE PROTECTION PLAN/.test(n)){
      return /\b(?:MAC|MACBOOK|IMAC|MB PRO|MB AIR)\b/.test(n)?"PROTEKSI LEGACY MAC":"PROTEKSI LEGACY";
    }
    if (/\b(?:AIRPODS|HEADPHONES|BEATS|AUDIO)\b/.test(n)) return "PROTEKSI AUDIO AIRPODS";
    for (const product of ["IPHONE","IPAD","MAC","APPLE WATCH"]) {
      if(n.includes(product))return "PROTEKSI "+product;
    }
    return "PROTEKSI";
  }
  // Identifiable Speck range or explicit cross-brand text cannot be attributed to another brand.
  if(b!=="SPECK"&&/\bPRESIDIO PERFECT CLEAR GRIP\b/.test(n))return "";
  if(b==="MONOCOZZI"&&/^MICROPACK WALL CHARGER\b/.test(n))return "";
  if(b==="IBACKS"&&/\bPRESIDIO\b/.test(n))return "";
  if(b==="MUTUALL"){
    if(/\bAIRPODS\b/.test(n))return "EARBUD CASE";
    if(/\b(?:IPAD|TABLET)\b/.test(n))return "CASE";
    if(/\b(?:IP(?:HONE)? ?\d+|IPHONE)\b/.test(n)&&/CASE|CASING|PROTECTION/.test(c))return "PHONE CASE";
  }
  if(b==="UNIQ"&&/\b(?:COVEX|XENON)\b/.test(n))return "FRONT SCREEN";
  if(b==="UNIQ"&&/\bOPTIX\b/.test(n)&&/\b(?:LENPRT|CAMLENS|LENS|FRAMEGUARD)\b/.test(n))return "BACK SCREEN";
  if(b==="UNIQ"){
    if(/\bCYPRUS RE\b/.test(n))return "SLEEVE";
    if(/\b(?:CLARO|VERO) MACBOOK NEO\b/.test(n))return "CASE";
    if(/\bSTOCKHOLM MESSENGER\b/.test(n))return "BAGS";
  }
  if(b==="MICROPACK"&&/\bMMW 01\b/.test(n))return "WALLET";
  if(b==="MICROPACK"&&/\bCASE MAC NEO TRANS\b/.test(n))return "CASE";
  if(b==="MONOCOZZI"&&/\bLUCID MAGNETIC WALLET\b/.test(n))return "WALLET";
  if(b==="PANZERGLASS"&&/\bHOOPS\b/.test(n))return "BACK SCREEN";
  if(b==="JBL"&&/\bCHARGE 6\b/.test(n))return "SPEAKER";
  if(b==="JBL"&&/\bTOUR ONE\b/.test(n))return "HEADPHONE";
  if(b==="APPLE"){
    if(/\b(?:CROSSBODY|WRIST) STRAP\b/.test(n))return "CROSSBODY";
    if(/\bEARPODS\b/.test(n))return "EARPHONE";
    if(/\b(?:APPLE WATCH|AW) (?:MAG|MAGNETIC|CHARGE)\b/.test(n)&&/\b(?:CHARGER|CHARGING|CHARGE)\b/.test(n))return "CHARGER";
    if(/\b(?:THUNDERBOLT [45]|USB C TO MAGSAFE 3|USB C TO APPLE PENCIL|LIGHTNING (?:TO )?DIGITAL AV|USB C DIGITAL AV|USB C VGA|USB C TO USB ADAPTER|USB C TO LIGHTNING ADAPTER|USB C TO 3 5 ?MM|LIGHTNING 3 5 MM|LIGHTNING TO USB CABLE)\b/.test(n))return "CONNECTOR";
    if(/\bWALLET\b/.test(n))return "WALLET";
    if(/\b(?:MAGIC|SMART) KEYB(?:OARD|RD)\b/.test(n))return "KEYBOARD";
  }
  if(b==="NILKIN"&&/\bKEYBOARD CASE FOR IPAD\b/.test(n))return "KEYBOARD";
  if(b==="UNIQ"&&/\bCASESTUDI\b/.test(n))return ""; // master brand conflict; no cross-brand substitution
  if(b==="ELAGO"&&/\b(?:EARBUDS? HOOK|EAR HOOKS?)\b/.test(n))return "EAR HOOK";
  if(b==="STM"&&/\bMAGADAPTER\b/.test(n))return "MAGNETIC RING";
  if(b==="QCY"&&/\b(?:MELOBUDS|T31)\b/.test(n))return "EARPHONE";
  if(b==="AULUMU"&&/\bA39 AIRPODS 3\b/.test(n)&&!/\bAIRPODS PRO 3\b/.test(n))return "";
  if(b==="ANKER"&&/\bSOUNDCORE WAKEY\b/.test(n))return "SPEAKER";
  if(b==="PANZERGLASS"&&/\bFENDER\b/.test(n))return "BACK SCREEN";
  if(b==="RAPTIC"&&/\bPB AIR MAGSTAND 10000MAH\b/.test(n))return "POWERBANK";
  if(b==="RIVACASE"&&/\bMESSENGER\b/.test(n))return "BAGS";
  if(b==="PHILIPS"&&/\b(?:TAE\d+[A-Z]*|TAQ\d+[A-Z]*|TAT\d+[A-Z]*|HEADSET NECKBAND)\b/.test(n))return "EARPHONE";
  if(b==="PHILIPS"&&/\bTAH\d+[A-Z]*\b/.test(n))return "HEADPHONE";
  if(b==="PHILIPS"&&/\bUSB C MALE TO USB 3 0 FEMALE ADAPTER\b/.test(n))return "CONNECTOR";
  if(b==="MONOCOZZI"&&/\b(?:ROPE PHONE STRAP|PHONE STRAP)\b/.test(n))return "CROSSBODY";
  if(b==="UGREEN"&&/\bUSB C TO C\b/.test(n))return "CONNECTOR";
  if(b==="AELEMENTS"&&/\b(?:MAG 360 QI2|MODEL A 5 IN 1|OMNIA M3)\b/.test(n))return "CHARGER";
  if(b==="SONY"&&/\bTWS\b/.test(n))return "EARPHONE";
  if (c === "POWER CABLE" || c === "ADAPTER KABEL" || c === "ADAPTER AND CABLE") {
    if(b==="PHILIPS"&&/\bPB ?(?:5|10) 000MAH\b/.test(n))return "POWERBANK";
    if(b==="IBACKS"&&/\b(?:\d+ WATT|\d+W)\b/.test(n)&&/\b(?:CHARGER|TRAVEL|PORT)\b/.test(n))return "CHARGER";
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
function canonicalProductName(name:string,brand:string,group:string):string {
  let n=key(name).replace(/\b(\d+) ?WATT\b/g,"$1W");
  if(brand==="IBACKS"){
    n=n.replace(/\bMARK3\b/g,"MARK 3").replace(/\bMARK 3 STAND FRAME(?: CRYSTAL)?\b/g,"MARK 3 STAND FRAME");
    if(group==="CHARGER"){
      if(/\b65W 3 USB PORT DUAL C USB A\b/.test(n))n+=" VOLTIX 65W";
      if(/\bHELIOS\b/.test(n)&&/\b30W\b/.test(n))n+=" HELIOS 30W";
      if(/\bHELIOS\b/.test(n)&&/\b20W\b/.test(n))n+=" HELIOS 20W";
    }
    if(group==="CONNECTOR"&&/\bMOLITEV\b/.test(n)){
      if(/\b240W\b/.test(n)&&/\bTHUNDERBOLT 4\b/.test(n))n+=" MOLITEV 240W THUNDERBOLT 4";
      if(/\b100W\b/.test(n))n+=" MOLITEV 100W";
    }
    if(group==="POWERBANK"&&!/\bV2\b/.test(n)&&/\b10000MAH\b/.test(n)){
      if(/\bMAGXEN\b/.test(n))n+=" MAGXEN 10000MAH";
      if(/\bMAGNOOM\b/.test(n))n+=" MAGNOOM 10000MAH";
    }
  }
  if(brand==="MUTUALL"){
    n=n.replace(/\bMGSF\b/g,"MAGSAFE").replace(/\bCLR PULSE\b/g,"COLOR PULSE").replace(/\bALP LOOP\b/g,"ALPINE LOOP").replace(/\bWILD SRS\b/g,"WILD");
  }
  if(brand==="APPLE"){
    if(group==="BAND"&&/^WATCH (?:N )?(?:40|41|42|44|45|46|49)(?:MM)?\b/.test(n)){
      if(/\b(?:LTHR LOOP|LTR LOOP|LEATHER LOOP|LTHLP)\b/.test(n))n+=" LEATHER LOOP";
      else if(/\b(?:MOD BCKL|MD BKL|MD BCKL|MODERN BCKLE|MDNBK)\b/.test(n))n+=" LEGACY LEATHER MODERN BUCKLE";
      else if(/^WATCH N /.test(n)&&/\b(?:SL|SPRT LOOP|SPTLP)\b/.test(n))n+=" NIKE SPORT LOOP";
      else if(/^WATCH N /.test(n)&&/\b(?:SP|SPORT)\b/.test(n))n+=" NIKE SPORT BAND";
      else if(/\b(?:SPORT LOOP|SPRT LOOP|SPTLP)\b/.test(n))n+=" SPORT LOOP";
      else if(/\bSPORT\b/.test(n))n+=" SPORT BAND";
    }
    if(group==="BAND"&&/\bAPPLE WATCH 44 .* LTL\b/.test(n))n+=" LEATHER LOOP";
    if(group==="BAND"&&/\b(?:APPLE WATCH|AW BAND)\b/.test(n)){
      const aliases:[RegExp,string][]=[[/\b(?:NSB|NS)\b/,"NIKE SPORT BAND"],[/\b(?:NSL|NL)\b/,"NIKE SPORT LOOP"],[/\b(?:SB|SP|SPORT)\b/,"SPORT BAND"],[/\bSL\b/,"SPORT LOOP"],[/\bMG\b/,"MAGNETIC LINK"],[/\b(?:MB|MBK)\b/,"MODERN BUCKLE"],[/\bALP\b/,"ALPINE LOOP"],[/\bTL\b/,"TRAIL LOOP"],[/\bOB\b/,"OCEAN BAND"]];
      let matched=false;
      for(const [re,series] of aliases) if(re.test(n)){ n+=" "+series;matched=true;break; }
      if(!matched&&/\b(?:GOLD|GRAPHITE|SILVER|TITANIUM|TI|BLACK) ML(?: FAE)?$/.test(n))n+=" MILANESE LOOP";
    }
    if(group==="CASE"){
      if(/\bIPHONE (?:13|14)\b/.test(n)&&/\bLE CASE\b/.test(n))n+=" IPHONE LEATHER CASE";
      if(/\bIPAD\b/.test(n)&&/\bLEATHER SMRT CVR\b/.test(n))n+=" LEATHER SMART COVER";
      n=n.replace(/\bSI CASE\b/g,"SILICONE CASE").replace(/\bCL CASE\b/g,"CLEAR CASE").replace(/\bTE CASE\b/g,"TECHWOVEN CASE");
      if(/\bIPAD\b/.test(n)&&/\bSMART (?:FOLIO|COVER)\b/.test(n))n+=" IPAD SMART FOLIO";
    }
    if(group==="WALLET"&&/\bIPHONE LE WALLET\b/.test(n))n+=" IPHONE LEATHER WALLET";
    if(group==="CHARGER"){
      n=n.replace(/\bAPPLE(45|60)W MAGSAFE2 PADPTR\b/g,"$1W MAGSAFE 2 POWER ADAPTER");
      if(/\bAPPLE WATCH MAG FAST CHARGER\b/.test(n))n+=" APPLE WATCH MAGNETIC FAST CHARGER";
      if(/\bAW MAGNETIC CHARGING CABLE\b/.test(n)||/\bAPPLE WATCH CHARGE CABLE USB C\b/.test(n))n+=" APPLE WATCH MAGNETIC CHARGING CABLE";
    }
    if(group==="CONNECTOR"){
      if(/\bTHUNDERBOLT (4|5) USB C PRO CABLE\b/.test(n))n=n.replace(/\bTHUNDERBOLT (4|5) USB C PRO CABLE\b/g,"THUNDERBOLT $1 PRO CABLE");
      if(/\bLIGHTNING TO DIGITAL AV ADAPTER\b/.test(n))n+=" LIGHTNING DIGITAL AV ADAPTER";
      if(/\bUSB C TO 3 5MM HEADPHONE JACK ADAPTER\b/.test(n))n+=" USB C TO 3 5 MM HEADPHONE ADAPTER";
    }
    if(group==="EARPHONE"){
      n=n.replace(/\bEARPODS WITH LIGHTNING CONNECTOR\b/g,"EARPODS LIGHTNING CONNECTOR");
      if(n==="AIRPODS 5")n+=" USB C";
    }
    if(group==="KEYBOARD"){
      n=n.replace(/\bMAGIC KEYBRD\b/g,"MAGIC KEYBOARD");
      if(/\bIPAD\b/.test(n)&&/\bMAGIC KEYBOARD\b/.test(n)&&!/\bFOLIO\b/.test(n))n+=" MAGIC KEYBOARD FOR IPAD";
      else if(/\bMAGIC KEYBOARD\b/.test(n)&&!/\b(?:TOUCH ID|FOLIO|IPAD|IPADPRO|AIR|NUM)\b/.test(n))n+=" MAGIC KEYBOARD MAC";
    }
    if(group==="STYLUS"&&/\bAPPLE PENCIL IPAD PRO 2ND GEN\b/.test(n))n+=" PENCIL 2ND GEN";
    else if(group==="STYLUS"&&n==="APPLE PENCIL IPAD PRO")n+=" PENCIL 1ST GEN";
  }
  if(brand==="BELKIN"){
    if(group==="CHARGER"){
      if(/\b25W\b/.test(n)&&/\bPPS\b/.test(n))n+=" BOOSTCHARGE 25W PPS";
      if(/\b30W\b/.test(n)&&/\bPPS\b/.test(n))n+=" BOOSTCHARGE 30W PPS";
      if(/\b140W\b/.test(n)&&/\bPPS\b/.test(n))n+=" BOOSTCHARGE PRO 140W";
      if(/\b108W\b/.test(n)&&/\b4 PORT GAN\b/.test(n))n+=" BOOSTCHARGE PRO 108W";
      if(/\bDUAL WALL CHARGER 65W\b/.test(n))n+=" BOOSTCHARGE PRO DUAL 65W";
      if(/\b60W USB C WALL CHARGER\b/.test(n))n+=" BOOSTCHARGE PRO 60W";
    }
    if(group==="POWERBANK"&&/\b(?:MAGSAFE|MAGSAVE) 5K MAH STAND\b/.test(n))n+=" BOOSTCHARGE 5K MAGNETIC STAND";
  }
  if(brand==="UGREEN"&&group==="CHARGER"){
    if(/\b(?:USB C GAN FAST CHARGER 30W|30W USB C PD GAN FAST CHARGER)\b/.test(n))n+=" NEXODE GAN 30W";
    if(/\b20W USB C GAN FAST CHARGER\b/.test(n))n+=" NEXODE GAN 20W";
  }
  if(brand==="AUKEY"){
    if(group==="POWERBANK"&&/\bPOWER BANK MS03\b/.test(n))n+=" PB MS03";
    if(group==="CONNECTOR"&&/\bDCC242\b/.test(n))n+=" CB DCC242";
  }
  if(brand==="AELEMENTS"&&group==="CONNECTOR")n=n.replace(/\bILNIO C100\b/g,"ILINIO C100");
  if(brand==="BASEUS"&&group==="CONNECTOR"){
    if(/\bTUNGSTEN\b/.test(n))n+=" TUNGSTEN GOLD";
    if(/\bFREE2PULL\b/.test(n)&&/\b100W\b/.test(n))n+=" FREE2PULL 100W";
  }
  if(brand==="AELEMENTS"&&group==="CHARGER"&&/\bOMNIA GAN 65W 3PORT\b/.test(n))n+=" OMNIA X65";
  if(brand==="CASESTUDI"&&group==="CASE"&&/\b(?:APP 3|AIRPODS PRO 3)\b/.test(n)){
    if(/\bGUARDIAN\b/.test(n))n+=" GUARDIAN AIRPODS PRO 3";
    if(/\bIMPACT\b/.test(n))n+=" IMPACT AIRPODS PRO 3";
  }
  if(brand==="INCASE"&&group==="CASE"&&/\bIP16 PRO ASPH ICON MAG\b/.test(n))n+=" ICON MAG";
  if(brand==="ITSKIN"&&group==="CASE"){
    n=n.replace(/\bHYBR R SOL FOL\b/g,"HYBRID R SOLID FOLIO").replace(/\bMAG HYB SLING\b/g,"HYBRID R SLING");
  }
  if(brand==="MONOCOZZI"&&group==="CASE"){
    if(/\bLUCID MAGCASE LENS STAND\b/.test(n))n+=" LUCID LENS STAND";
    if(/\bLUCID SLIM\b/.test(n)&&/\b(?:MBA|MBP|MACBOOK)\b/.test(n))n+=" LUCID SLIM MACBOOK";
    if(/\bIPAD\b/.test(n)&&/\bDROP PROOF\b/.test(n))n+=" SAFEPROTECT IPAD DROP PROOF";
  }
  if(brand==="CARE"&&group==="CASE"&&/\bFEATURE KS\b/.test(n))n+=" FEATURE KICKSTAND";
  if(brand==="NILKIN"&&group==="CASE"&&/\bSUPER FROSTED MAGNETIC\b/.test(n))n+=" SUPER FROSTED SHIELD MAGNETIC";
  if(brand==="DIVOOM"&&group==="SPEAKER")n=n.replace(/\bDITOOMIC\b/g,"DITOO MIC");
  if(brand==="UNIQ"&&group==="CASE")n=n.replace(/\bCAM CLICK\b/g,"CAMDEN CLICK").replace(/\bLOFEPRO\b/g,"LIFEPRO");
  if(brand==="UNIQ"&&group==="CASE"&&/\b(?:IP|IPHONE) DUO\b/.test(n)){
    if(/\bVELIX\b/.test(n))n+=" VELIX DUO";
    if(/\bELIX\b/.test(n))n+=" ELIX DUO";
    if(/\bLPXTREM\b/.test(n))n+=" LIFEPRO XTREME DUO";
  }
  if(brand==="UNIQ"&&group==="FRONT SCREEN"&&/\bCOVEX\b/.test(n)){
    if(/\b(?:PRIV|PRIVACY)\b/.test(n))n+=" COVEX PRIVACY";
    else if(/\b(?:CLR|CLEAR)\b/.test(n))n+=" COVEX CLEAR";
  }
  if(brand==="UNIQ"&&group==="FRONT SCREEN"&&/\bXENON\b/.test(n)&&/\b(?:CLR|CLEAR)\b/.test(n))n+=" XENON CLEAR";
  if(brand==="UNIQ"&&group==="BACK SCREEN"&&/\bOPTIX\b/.test(n)&&/\bCAMLENS\b/.test(n))n+=" OPTIX ALUMINIUM LENS";
  if(brand==="ARCPULSE"&&group==="CASE"&&/\b(?:ARC PULSE|IP(?:HONE)? ?\d+)\b/.test(n))n+=" ARC PULSE";
  if(brand==="MONOCOZZI"&&group==="CASE"&&/\bIPAD\b/.test(n)&&/\bLUCID REFINED\b/.test(n)&&!/\bRAISE\b/.test(n))n+=" LUCID REFINED IPAD FOLIO";
  if(brand==="ZAGG"&&group==="CASE"){
    n=n.replace(/\b(?:CRYSTL PALACE|CRYS PALACE|CRY PAL)\b/g,"CRYSTAL PALACE").replace(/\bSANTACRUZ\b/g,"SANTA CRUZ");
    if(/\bCRYSTAL PALACE SNAP KS\b/.test(n))n+=" CRYSTAL PALACE SNAP KICKSTAND";
    if(/\bIRIDESCENT SNAP\b/.test(n))n+=" MILAN SNAP IRIDESCENT";
  }
  if(brand==="ELAGO"&&group==="CASE"&&/\bMAGNETIC SILICONE\b/.test(n))n+=" MAGSAFE SILICONE";
  if(brand==="UNIQ"&&group==="BACK SCREEN"){
    if(/\bOPTIX FRAMEGUARD IP17\b/.test(n))n+=" OPTIX CLEARSHIELD FRAMEGUARD";
    else if(/\bOPTIX IP DUO (?:BLU|SV)\b/.test(n))n+=" OPTIX ALUGUARD IPHONE DUO";
    else if(/\bOPTIX\b/.test(n)&&/\bIP17\b/.test(n)&&/\b(?:STERLING|SLATE|DEEP NV|SUNSET|IRDCNT|MIDNIGHT|ECLIPSE|STARLIGHT)\b/.test(n))n+=" OPTIX ALUGUARD IPHONE 17";
    else if(/\bOPTIX\b/.test(n)&&/\b(?:IP16|IPH16)(?:PRO)?\b/.test(n)&&/\bCAMERA LENS\b/.test(n))n+=" OPTIX ALUGUARD IPHONE 16";
    else if(/\bIP18 P PM OPTIX LENPRT (?:BLACK|SILVER|BLUE|BURG|IRI)\b/.test(n))n+=" OPTIX ALUGUARD IPHONE 18";
  }
  if(brand==="UNIQ"&&group==="CASE")n=n.replace(/\bCOMBATDUO\b/g,"COMBAT DUO");
  if(brand==="UNIQ"&&group==="BAND"){
    if(/\bREV COL STRAP\b/.test(n)&&/\b(?:TRBLU|LSBLU)\b/.test(n))n+=" REVIX IV";
    n=n.replace(/\bREVIXEVO\b/g,"REVIX EVO").replace(/\bREV IV\b/g,"REVIX IV");
  }
  if(brand==="MICROPACK"){
    if(group==="CASE"&&/\bCASE MAC NEO TRANS\b/.test(n))n+=" MPC NEO";
    if(group==="FRONT SCREEN"&&/\b(?:MB NEO 13 PRIVACY ANTIBLUE|MBK AIR 13 PRIVACY|MBK PRO 14 PRIVACY)\b/.test(n))n+=" MPF PRIVACY SCREEN FILTER";
    if(group==="KEYBOARD"&&/\bKEYBOARD WL 3 MODES MECHANICAL\b/.test(n))n+=" K 168WM";
    if(group==="POWERBANK"){
      if(/\bMAG 1035 10K MAH 35W 3IN1\b/.test(n))n+=" WPB 1035";
      if(/\bMAG 2100 15K MAH 15W QI2\b/.test(n))n+=" WPB 2100";
      if(/\bWPB MAGNETIC W WATCH 10K 4IN1 USB C\b/.test(n))n+=" WPB W10";
      if(/\bWIRELESS MAGNETIC 5000 MAH SLIM\b/.test(n))n+=" WPB 5S";
      if(/\b1035C\b/.test(n))n+=" PB 1035C";
      if(/\b2065C\b/.test(n))n+=" PB 2065C";
    }
  }
  if(brand==="PHILIPS"){
    n=n.replace(/\b((?:TAH|TAQ|TAT|TAE)\d{4})(?:BK|WT|BL|PK|DB)\b/g,"$1");
    if(group==="POWERBANK"&&/\bMAGSAVE WIRELESS CHARGER PB ?5 000MAH\b/.test(n))n+=" MAGNETIC WIRELESS 5000MAH";
    if(group==="POWERBANK"&&/\bMAGSAVE WIRELESS CHARGER PB ?10 000MAH\b/.test(n))n+=" MAGNETIC WIRELESS 10000MAH";
  }
  if(brand==="CASESTUDI"&&group==="CASE"){
    n=n.replace(/\bAIRPODSPRO(?=\d|\b)/g,"AIRPODS PRO ").replace(/\bIMPMGSFE CASE\b/g,"IMP MAGSAFE CASE");
  }
  if(brand==="MICROPACK"&&group==="CONNECTOR"){
    if(/\b60W SOFT SILICONE C TO C\b|\bUSB C TO C 60W SILICONE\b/.test(n))n+=" MC C60L 60W";
    n=n.replace(/\bI100\b/g,"I 100").replace(/\bI201\b/g,"I 201");
  }
  if(brand==="MICROPACK"&&group==="CHARGER"){
    if(/\b35W GAN USB C USB A TRAVEL\b/.test(n))n+=" 35W UNIVERSAL DUAL PORT";
    if(/\b70W GAN 3 PORT W TRAVEL\b/.test(n))n+=" 70W UNIVERSAL TRAVEL";
    if(/\b33W GAN ESSENCE\b/.test(n))n+=" ESSENCE 33W";
    if(/\b65W GAN ESSENCE\b/.test(n))n+=" ESSENCE 65W";
    if(/\b35W USB C UNIVERSAL\b/.test(n))n+=" MWC 135 35W";
    if(/\bTRAVEL WALL CHARGER MINI 4IN1 100W GAN\b/.test(n))n+=" MWC 3100 100W";
  }
  if(brand==="SONY"){
    n=n.replace(/\bWF ?1000XM6\b/g,"WF 1000XM6").replace(/\bWF ?C710N?\b/g,"WF C710N").replace(/\bWF ?C510\b/g,"WF C510").replace(/\b(?:WH )?CH730N\b/g,"WH CH730N").replace(/\bWH ?1000XM6[PSBL]?\b/g,"WH 1000XM6").replace(/\bFIELD3\b/g,"FIELD 3").replace(/\bFIELD5\b/g,"FIELD 5");
  }
  if(brand==="JBL")n=n.replace(/\bT660 BTNC\b/g,"T660 NC").replace(/\bAUTH (200|300|500)\b/g,"AUTHENTICS $1").replace(/\bENDUPACE\b/g,"ENDURANCE PACE").replace(/\bENDUZONE\b/g,"ENDURANCE ZONE").replace(/\bENDURPEAK 3\b/g,"ENDURANCE PEAK 3").replace(/\bTBEAM\b/g,"TUNE BEAM").replace(/\bTBUDS\b/g,"TUNE BUDS").replace(/\bWBEAM\b/g,"WAVE BEAM").replace(/\bWBUDS\b/g,"WAVE BUDS").replace(/\bLIVE ?670 ?NC\b/g,"LIVE 670NC").replace(/\bLIVE ?770 ?NC\b/g,"LIVE 770NC");
  if(brand==="UAG"){
    n=n.replace(/\bTRESTLEST\b/g,"TRESTLES").replace(/\bPLASMA XTE360\b/g,"PLASMA XTE 360").replace(/\bPLASMAXTE\b/g,"PLASMA XTE").replace(/\bESS ARMOR\b/g,"ESSENTIAL ARMOR").replace(/\bMON PRO\b/g,"MONARCH PRO").replace(/\bPATHFIND\b/g,"PATHFINDER");
    if(group==="CASE"&&/\bIP15 PROMAX MAG MONARCH\b/.test(n))n+=" MONARCH PRO";
  }
  if(brand==="ELAGO"&&group==="CASE"){
    n=n.replace(/\bIPAD PRO11\b/g,"IPAD PRO 11").replace(/\bMAGSAFE SILICON CASE\b/g,"MAGSAFE SILICONE");
  }
  if(brand==="INCASE"&&group==="CASE"&&/\bIP16 PRO ASPH ICON MAG\b/.test(n))n+=" ICON MAG";
  if(brand==="ITSKIN"&&group==="CASE"){
    if(/\bMAG HYB STN\b|\bMAG HY STN\b/.test(n))n+=" HYBRID R STAND MAGSAFE";
    if(/\bMAG (?:SUPRAME|SPRM) CLEAR\b|\bSPR CLR MAG\b|\bSUPREME MAGCLEAR\b/.test(n))n+=" SUPREME R CLEAR MAGSAFE";
    if(/\bHYB CLR\b.*\bMAG\b/.test(n))n+=" HYBRID R CLEAR MAGSAFE";
  }
  if(brand==="CARE"&&group==="CASE"&&/\bFEATURE KICK MAG\b/.test(n))n+=" FEATURE KICKSTAND";
  if(brand==="CARE"&&group==="CASE"&&/\bURBAN KS CLEAR\b/.test(n))n+=" FEATURE KICKSTAND";
  if(brand==="KATESPADE"&&group==="CASE"){
    n=n.replace(/\bCHUNKY GLITTER\b/g,"CHUNKY GLITT").replace(/\bAUTUMN TOILE\b/g,"AUTUMN TOIL").replace(/\bICON DUSK ROSE\b/g,"ICON DUSK ROS");
  }
  if(brand==="NILKIN"){
    n=n.replace(/\bCUBE FOLDABLE KEYBOARD\b/g,"CUBE POCKET KEYBOARD");
    if(group==="CASE")n=n.replace(/\bCAM PRO MAGNETIC\b/g,"CAM PRO MAGNET").replace(/\bTPU PRO MAG\b/g,"TPU PRO MAGNET");
    if(group==="KEYBOARD"&&/\bKEYBOARD CASE FOR IPAD\b/.test(n))n+=" BUMPER COMBO KEYBOARD";
  }
  if(brand==="ESR"&&group==="CASE")n=n.replace(/\bSTATSH STAND\b/g,"STASH STAND").replace(/\bCLASSICHYBIRD STSHSTAND\b/g,"CLASSIC HYBRID STASH STAND");
  if(brand==="TORRAS")n=n.replace(/\bQ3AIR\b/g,"Q3 AIR").replace(/\bQ3RUGG\b/g,"Q3 RUGGED").replace(/\bO3L\b/g,"O3 LIGHT");
  return n;
}
const phrase = (value: string) => " "+key(value).replace(/\bACTIVE NOISE CANCELLATION\b/g,"ANC").replace(/\bWITH\b/g,"").replace(/\s+/g," ").trim()+" ";
function matchScore(row: AdvantageRow, productName: string): number {
  if (!row[3]) return 0;
  if(brandKey(row[0])==="ANKER"&&key(row[2])==="ANKER POWERCORE MAGNETIC"&&!/\b(?:MAGNETIC|MAGSAFE|MAGNETIK)\b/.test(key(productName)))return 0;
  if(brandKey(row[0])==="QCY"&&key(row[3])==="MELOBUDS HT ANC"&&/\b(?:MELOBUDS NEO|T31)\b/.test(key(productName)))return 0;
  if(brandKey(row[0])==="QCY"&&key(row[3])==="H3"&&/\bH3 PRO\b/.test(key(productName)))return 0;
  const b=brandKey(row[0]);
  if(b==="PHILIPS"&&key(row[2])==="TAT1138"&&/algoritma AI/i.test(row[4]))return 0; // superseded by exact manufacturer driver record, retain original sheet row
  if(b==="UNIQ"&&key(row[3])==="REVIX"&&/\bREVIX PE\b/.test(productName))return 0;
  if(b==="MUTUALL"&&/MAGSAFE/.test(key(row[3]))&&/\bNON MAGSAFE\b/.test(key(productName)))return 0;
  if(b==="IBACKS"&&/MAGXEN|MAGNOOM/.test(key(row[3]))&&/\bV2\b/.test(key(productName))&&!/\bV2\b/.test(key(row[3])))return 0;
  const product=phrase(b==="ANKER"?productName.replace(/PowerLine(?=I{2,3}\b)/gi,"PowerLine "):productName);
  const brand=phrase(row[0]).trim();
  // Only whole, explicit source series names. Never match common words such as
  // "case", "USB-C", "series" or a brand token on its own.
  const alternatives=[row[3],row[2],...row[3].split("/"),...row[2].split("/")];
  const candidates=new Set<string>();
  for (const alternative of alternatives) {
    let value=phrase(alternative).trim().replace(/\bSERIES\b/g,"").trim();
    if(value.startsWith(brand+" "))value=value.slice(brand.length+1).trim();
    value=value.replace(/\s+/g," ");
    if ((value.length<3&&!((brandKey(row[0])==="QCY"&&value==="H3"&&key(row[3])==="H3")||(brandKey(row[0])==="SUDIO"&&["V3","K2","E3","F2"].includes(value)&&key(row[3])===value)))||/^(?:CASE|CASING|CABLE|CHARGER|POWERBANK|USB C|HEADPHONE|EARPHONE|STAND|SLEEVE|ADAPTER|BAND|MAGSAFE|PD|GAN|\d+W|\d+K|STANDARD|OTHER|APPLE)$/.test(value)) continue;
    candidates.add(value);
  }
  // An explicit series key beats a combined family on equal-length matches.
  // More-specific longer keys still win over an exact but shorter key.
  const seriesKey=phrase(row[3]).trim(), typeKey=phrase(row[2]).trim();
  return Math.max(0,...Array.from(candidates,token=>product.includes(" "+token+" ")?token.length*4+(token===seriesKey?1:0)+(token===seriesKey&&token===typeKey?1:0):0));
}
const mpKnown:Array<[RegExp,string,string,RegExp]>=[
      [/^MOKMCS-IP18P(?:M)?-CLR$/,"CASE","MCS IP18 SNAP EXACT",/\bMICROPACK SNAP IP18 17 PRO(?: MAX)? CLEAR\b/],
      [/^MOKMCS-IP-CLR$/,"CASE","MCS IP CLR EXACT",/\bMPC CASE IP 13 14 15 16E 17E SNAP CLEAR\b/],
      [/^MOKMDC-351$/,"CONNECTOR","MDC 351 LEGACY EXACT",/\bMINI DISPLAY TO VGA WHITE\b/],
      [/^MOKMDC-4HP$/,"CONNECTOR","MDC 4HP LEGACY EXACT",/\bUSB C TO HDMI 4K FHD AND HD\b/],
      [/^MOKMDC-3AE\.GRY$/,"CONNECTOR","MDC 3AE ETHERNET EXACT",/\bUSB C TO USB A HUB W ETHERNET\b/],
      [/^MOKPB-10000Q3(?:BLACK|GOLD)$/,"POWERBANK","PB 10000 Q3 LEGACY EXACT",/\bPB WITH QUICK CHARGE 3\b/],
      [/^MOKPB-10KLPD-BKGY$/,"POWERBANK","PB 10KLPD DISCOVERY EXACT",/\bPOWERBANK 10000KLPD\b/],
      [/^MOKMDC-3H-(?:SL|PK|YE|BL)$/,"CONNECTOR","MDC-3H 4K60 POWER HUB",/\bDATA CONVERTER 4 K 60 HZ 3 IN 1\b/],
      [/^MOKI-124PVC\/LE-(?:BK|RD)$/,"CONNECTOR","I-124LE",/\bCABLE USB A TO LIGHTINING 120CM\b/],
      [/^MOKMDC-4SL$/,"CONNECTOR","MDC-4SL",/\bPOWERHUB USB C TO 4A\b/],
      [/^MOKMDC-4A\.WHT$/,"CONNECTOR","MDC-4A",/\bUSB C TO 4 PORTS USB A HUB\b/],
      [/^MOKMDC-6-GY$/,"CONNECTOR","MDC-6 FLASH",/\bFLASH 6 USB C 6 IN 1\b/],
      [/^MOKMDC-8-GY$/,"CONNECTOR","MDC-8 FLASH",/\bFLASH 8 USB C 8 IN 1\b/],
      [/^MOKMSP-T01-WH$/,"STYLUS","MSP-T01",/\bSTYLUS PEN\b/],
      [/^MOKMWC-265PD-BK(?:-D)?$/,"CHARGER","MWC-265PD",/\bWALL CHARGER\b/],
      [/^MOKMWC-233PD-WH-EU$/,"CHARGER","MWC-233PD",/\bWALL CHARGER\b/],
      [/^MOKMWC-218PD-BK-EU$/,"CHARGER","MWC-218PD",/\bWALL CHARGER\b/],
      [/^MOKMWC-220PD-BK-EU$/,"CHARGER","MWC-220PD",/\bWALL CHARGER\b/],
      [/^MOKMWC-3100-TI$/,"CHARGER","MWC-3100 100W",/\b100W GAN\b/],
      [/^MOKMC-C240-BK$/,"CONNECTOR","MC-C240",/\b240W\b/],
      [/^MOKMC-C100-BK$/,"CONNECTOR","MC-C100",/\b100W\b/],
      [/^MOKMDC-N6T$/,"CONNECTOR","MDC-N6T",/\b6 IN 1\b/],
      [/^MOKI-130CL-BK$/,"CONNECTOR","I-130CL",/\bLIGHTINING\b/],
      [/^MOKMC-310C\.(?:BLK|GLD)$/,"CONNECTOR","MC-310C",/\bCABLE CHARGING DATA\b/],
      [/^MOKMC-AC13(?:BK|RD)$/,"CONNECTOR","MC-AC13",/\bMICRO USB\b/],
      [/^MOKMC-CC23BK$/,"CONNECTOR","MC-CC23",/\bUSB C TO USB C\b/],
      [/^MOKMDC-N8T$/,"CONNECTOR","MDC-N8T",/\b8 IN 1\b/],
      [/^MOKK-310W-EN-GY$/,"KEYBOARD","K-310W",/\bKEYBOARD\b/],
      [/^MOKKM-269W-EN-(?:OR|RD)$/,"KEYBOARD","KM-269W",/\bKEYBOARD MOUSE COMBO\b/],
      [/^MOKMPJ-02(?:-D)?$/,"MEDIA PLAYER","MPJ-02",/\bPROJECTOR\b/],
      [/^MOKMP-735B-(?:WH|BL|YE|PK)$/,"MOUSE","MP-735B",/\bMOUSE\b/],
      [/^MOKMP-746WDUALBLK$/,"MOUSE","MP-746W",/\bMOUSE\b/],
      [/^MOKMP-771W\.ST\.BK$/,"MOUSE","MP-771W",/\bMOUSE\b/],
      [/^MOKWPM-09G-BK$/,"POINTER","WPM-09G",/\bPRESENTER POINTER\b/],
      [/^MOKWPB-10-(?:PL|BK|PK)$/,"POWERBANK","WPB-10",/\bWIRELESS MAGNETIC\b/],
      [/^MOKPB-10S-(?:BK|TI)(?:-D)?$/,"POWERBANK","PB-10S",/\bPOWERBANK 10000 MAH\b/],
      [/^MOKWPB-310-(?:GY|PL)$/,"POWERBANK","WPB-310",/\bMAGNETIC WIRELESS PB\b/],
      [/^MOKPB-10KL-BK$/,"POWERBANK","PB-10KL",/\bBLAZER LITE\b/],
      [/^MOKWPB-1015M-GY$/,"POWERBANK","WPB-1015M",/\bPOWERWAVEIII\b/]
    ];
const philipsKnown:Array<[RegExp,string,string,RegExp]>=[
        [/^PHITAT4759(?:BK|DB|WT)(?:-D)?$/,"EARPHONE","TAT4759",/\b(?:TAT4759|EARPHONE|OWS)\b/],
        [/^PHITAE1018(?:BK|WT)(?:-D)?$/,"EARPHONE","TAE1018",/\b(?:WIRED|IN EAR|EARPHONES?|TAE1018)\b/],
        [/^PHITAE2146BK(?:-D)?$/,"EARPHONE","TAE2146",/\b(?:IN EAR|EARPHONES?|TAE2146)\b/],
        [/^PHITAT1138BK(?:-D)?$/,"EARPHONE","TAT1138",/\bTRUE WIRELESS\b/],
        [/^PHITAT1207(?:BK|BL|WT|YL)(?:-D)?$/,"EARPHONE","TAT1207",/\bTRUE WIRELESS\b/],
        [/^PHITAH1205BK(?:-D)?$/,"HEADPHONE","TAH1205",/\b(?:ONEAR|ON EAR)\b/],
        [/^PHITAH4205(?:BK|BL|WT|RD)(?:-D)?$/,"HEADPHONE","TAH4205",/\bBASS HEADPHONE\b/],
        [/^PHIDLP5312CW$/,"CHARGER","DLP5312CW",/\bWALL CHARGER\b/],
        [/^PHIDLP6335CB$/,"CHARGER","DLP6335CB",/\bWALL CHARGER\b/],
        [/^PHIDLP5329CW$/,"CHARGER","DLP5329CW",/\bWALL CHARGER\b/],
        [/^PHIDLC5130C$/,"CONNECTOR","DLC5130C",/\bCABLE\b/],
        [/^PHIDLC8631(?:B|P|V|W)$/,"CONNECTOR","DLC8631",/\bLIGHTNING\b/],
        [/^PHIDLC9530C$/,"CONNECTOR","DLC9530C",/\bUSB C TO C\b/],
        [/^PHISWA3080$/,"CONNECTOR","SWA3080",/\bADAPTER\b/],
        [/^PHIDLP8330CB$/,"CHARGER","DLP8330CB",/\bWIRELESS CHARGER\b/],
        [/^PHIDLC5541$/,"CONNECTOR","DLC5541",/\bLIGHTNING\b/],
        [/^PHIDLP7790HB$/,"POWERBANK","DLP7790HB",/\b10 000MAH\b/],
        [/^PHIDLP8612EB$/,"POWERBANK","DLP8612EB",/\bPOWERBANK\b/]
      ];
export function makeAccessoryAdvantagesLookup(rows: AdvantageRow[]) {
  const byBrandAndGroup=new Map<string,AdvantageRow[]>();
  for(const row of rows) for (const g of row[1].split(",")) {
    const k=brandKey(row[0])+":"+key(g);
    const group=byBrandAndGroup.get(k)||[];
    group.push(row); byBrandAndGroup.set(k,group);
  }
  return ({brand,category,name,sku}:AdvantageInput):AdvantageMatch|null=>{
    const skuModel=sonySkuModel(brand,name,sku);
    const mpCode=brandKey(brand)==="MICROPACK"&&sku?sku.trim().toUpperCase():"";
    const mp=mpCode?mpKnown.find(([re,,,kind])=>re.test(mpCode)&&kind.test(key(name))):undefined;
    if(skuModel==="conflict")return null;
    const appleAudio=brandKey(brand)==="APPLE"&&((sku==="APPMV7N2ID/A"&&/\bAIRPODS WITH CHRG CASE\b/.test(key(name)))||(sku==="APPMPNY3ID/A"&&/\bAIRPODS 3RD LIGHTNING CHARGING CASE\b/.test(key(name))));
    const mophieHub=brandKey(brand)==="MOPHIE"&&((sku==="MPI409912327"&&/\bHUB CONVERTER 3 IN 1\b/.test(key(name)))||(sku==="MPI409910268"&&/\bHUB CONVERTER 7 IN 1\b/.test(key(name))));
    const esrOverride=brandKey(brand)==="ESR"&&((sku==="ESR3132103001"&&/\bHALOLOCK WALLET BLACK\b/.test(key(name)))?"WALLET":(sku==="ESRISTG14CL"&&/\bIP14 ICE SHIELD GLASS CLEAR\b/.test(key(name)))?"CASE":(sku==="ESR6B02701"&&/\bKEYBOARD CASE DETACHABLE DARK GRAY\b/.test(key(name)))?"KEYBOARD":"");
    const casestudiDock=brandKey(brand)==="CASESTUDI"&&((sku==="CTU4895264401979"&&/\bSTAND DOCK PC GREY\b/.test(key(name)))||(sku==="CTU4895264401986"&&/\bSTAND DOCK GAME GREY\b/.test(key(name))));
    const iluvCable=brandKey(brand)==="ILUV"&&((/^IUV639247747(?:128|135)$/.test(sku||"")&&/\bUSB C TO LIGHTNING 3FT\b/.test(key(name)))||(/^IUV639247745(?:919|926)$/.test(sku||"")&&/\b2IN1 SYNC CHARGE LIGHTNING\b/.test(key(name))));
    const group=iluvCable?"CONNECTOR":appleAudio?"EARPHONE":mophieHub?"CONNECTOR":casestudiDock?"STANDING":esrOverride||skuModel?.group||mp?.[1]||categoryGroup(category,name,brand);
    if(!group)return null;
    const options=byBrandAndGroup.get(brandKey(brand)+":"+group)||[];
    if(!options.length)return null;
    let named=skuModel?name+" "+skuModel.model:mp?name+" "+mp[2]:name;
    // Apple MFi lists I-218 BK; Rose Gold master barcode is a different product and Gold not confirmed in current official results.
    if(brandKey(brand)==="MICROPACK"&&group==="CONNECTOR"&&sku==="MOKI-218BLACK"&&key(name)==="2 IN 1 CHARGE CABLE 1 8 M BLK")named+=" MICROPACK I218 BK MFI EXACT";
    if(brandKey(brand)==="RIVACASE"&&sku){
      const code=sku.trim().toUpperCase();
      if(group==="SLEEVE"){
        const exact:Record<string,string>={"RIV4260403572252":"7703","RIV4260403572269":"7703","RIV4260403575192":"7703","RIV4260403575208":"7704"};
        if(exact[code])named+=" "+exact[code];
        else if(/^RIVRIVA-7802-(?:YL|BG|BK)$/.test(code))named+=" 7802";
        else if(/^RIV7903 (?:BLUE|GREY)$/.test(code))named+=" 7903";
      }
      if(group==="BAGS"&&code==="RIV4260403573143")named+=" 8325";
    }
    if(brandKey(brand)==="PHILIPS"&&sku){
      const code=sku.trim().toUpperCase(),n=key(name);
      for(const [re,g,model,kind] of philipsKnown)if(re.test(code)&&g===group&&kind.test(n)){named+=" "+model;break;}
    }
    if(brandKey(brand)==="ESR"&&sku&&sku.trim().toUpperCase()==="ESRPB10BK2G505")return null; // recall model; master label must be verified with local distributor
    if(brandKey(brand)==="ESR"&&sku){
      if(group==="CASE"&&sku==="ESRISTG14CL"&&/\bIP14 ICE SHIELD GLASS CLEAR\b/.test(key(name)))named+=" ICE SHIELD GLASS CASE FAMILY";
      if(group==="CASE"&&sku==="ESR1A7210103"&&/\bIP15 FROSTED BLACK\b/.test(key(name)))named+=" CLASSIC PRO HALOLOCK IPHONE 15 EXACT";
      if(group==="FRONT SCREEN"&&sku==="ESR1D6570301"&&/\bIP15 SCREEN\b/.test(key(name)))named+=" TEMPERED GLASS IPHONE 15 FAMILY";
      if(group==="KEYBOARD"&&sku==="ESR6B02701"&&/\bKEYBOARD CASE DETACHABLE DARK GRAY\b/.test(key(name)))named+=" SHIFT DETACHABLE IPAD AIR FAMILY";
      if(group==="WALLET"&&sku==="ESR3132103001"&&/\bHALOLOCK WALLET BLACK\b/.test(key(name)))named+=" HALOLOCK VEGAN LEATHER WALLET STAND FAMILY";
    }
    if(brandKey(brand)==="ESR"&&group==="CASE"&&sku){
      if(sku==="ESR1A00400101"&&/\bIP18 PRO SET CLEAR\b/.test(key(name)))named+=" CLASSIC HYBRID IP18 PRO BUNDLE";
      if(/^ESR1A(?:86300108|86400110)$/.test(sku)&&/\bIP18 PRO(?:MAX)? CLEAR\b/.test(key(name)))named+=" CLASSIC HYBRID IP18 PRO FAMILY";
    }
    if(brandKey(brand)==="NILKIN"&&group==="FRONT SCREEN"&&sku){
      if(/^NKNSS\.CPP\.(?:059|054|057)\.001$/.test(sku)&&/\bTG EXPLOSION CP PRO\b/.test(key(name)))named+=" AMAZING CPPLUS PRO FAMILY";
      if(/^NKNSS\.XPR\.001\.(?:076|080|081)$/.test(sku)&&/\bTG EXPLO(?:SION|TION) H PRO\b/.test(key(name)))named+=" AMAZING HPLUS PRO FAMILY";
    }
    if(brandKey(brand)==="NILKIN"&&group==="CASE"&&sku){
      if(sku==="NKNSS.CLL.001.003"&&/\bZ FLIP 6 CAM FLIP LATHER PURPLE\b/.test(key(name)))named+=" NILLKIN CAMSHIELD FLIP Z6 EXACT";
      if(sku==="NKNSS.CPR.001.001"&&/\bS24 ULTRA CAM PROP BLACK\b/.test(key(name)))named+=" CAMSHIELD CAMPROP S24 FAMILY";
      if(sku==="NKNSS.SFM.023.002"&&/\bS26 FE CASE FROST SHIELD TR BLK\b/.test(key(name)))named+=" FROSTED SHIELD CLEAR FAMILY";
      if(/^NKNSS\.TPP\.(?:010|013)\.001$/.test(sku)&&/\bTPU PRO WHITE\b/.test(key(name)))named+=" NATURE TPU PRO BASIC FAMILY";
      if(/^NKNSS\.SFM\.01[012]\.00[13]$/.test(sku)&&/\bS25(?: PLUS| ULTRA)? HC PRO MAGNET\b/.test(key(name)))named+=" FROSTED SHIELD PRO MAGNETIC S25";
      if(sku==="NKNSS.SFM.005.001"&&/\bS24 ULTRA HC PRO MAG\b/.test(key(name)))named+=" FROSTED SHIELD PRO MAGNETIC S24";
      if(sku==="NKNSS.SFP.013.003"&&/\bS24 ULTRA HC PRO BLUE\b/.test(key(name)))named+=" FROSTED SHIELD PRO NONMAG S24";
    }
    if(brandKey(brand)==="AELEMENTS"&&sku){
      if(group==="CHARGER"&&sku==="AMNAPAADX6IUSWH"&&/\bOMNIA X6I PD COMPACT CHARGER\b/.test(key(name)))named+=" OMNIA X6I EXACT";
      if(group==="POWERBANK"&&sku==="AMN4710343475934"&&/\bMAG 5 5 IN 1 W PB 10K MAH\b/.test(key(name)))named+=" MAG 5 5 IN 1 FAMILY";
      if(group==="CHARGER"&&sku==="AMNAPAADX35ATHBK"&&/\bOMNIA GAN 35W\b/.test(key(name)))named+=" OMNIA X35A";
      if(group==="CHARGER"&&sku==="AMNAPAADL35EUGY"&&/\bGAN 35W\b/.test(key(name)))named+=" ADAM L35";
      if(group==="CHARGER"&&sku==="AMNAPAADL65EUWH"&&/\bGAN 65W\b/.test(key(name)))named+=" ADAM L65";
      if(group==="STYLUS"&&/^AMNAACADPEN(?:BL|PK|WH|BK)$/.test(sku)&&/\bSTYLUS PEN\b/.test(key(name)))named+=" ADAM PEN IPAD STYLUS";
    }
    if(brandKey(brand)==="ANKER"&&sku){
      const a=sku.match(/^ANK(A2699|A2698|A2348|A2643|A2642|A8060|A80B6)(?:L11|L21|G11|G21|H11|H21)$/);
      if(a&&((group==="CHARGER"&&/\bCHARGER\b/.test(key(name))&&!/^A80/.test(a[1]))||(group==="CONNECTOR"&&/\bCABLE\b/.test(key(name))&&/^A80/.test(a[1]))))named+=" ANKER "+a[1];
    }
    if(brandKey(brand)==="UGREEN"&&sku){
      if(group==="CONNECTOR"&&/^UGN7052[35]$/.test(sku)&&/\bCABLE C TO LIGHTNING NYLON\b/.test(key(name)))named+=" US304 70523 70525 EXACT";
      if(group==="CHARGER"&&sku==="UGN10220"&&/\b20W MINI PD FAST CHARGING\b/.test(key(name)))named+=" CD241 10220 EXACT";
      if(group==="CHARGER"&&sku==="UGN90610"&&/\bADAPTOR 25W BLACK\b/.test(key(name)))named+=" CD250 90610 FAMILY";
      if(group==="POWERBANK"&&sku==="UGN80917"&&/\bPOWERBANK 20W 10000MAH BLUE\b/.test(key(name)))named+=" PB172 80917 EXACT";
      if(group==="CHARGER"&&sku==="UGN60450"&&/\b20W\b/.test(key(name)))named+=" UGREEN 60450";
      if(group==="CONNECTOR"&&/^UGN7042[79]$/.test(sku)&&/\bUSB C TO C ALUMINUM CASE\b/.test(key(name)))named+=" UGREEN 70427 70429";
      if(group==="POWERBANK"&&/^UGN(?:15086|25208)$/.test(sku)&&/\bPOWERBANK\b/.test(key(name)))named+=" UGREEN "+sku.slice(3);
    }
    if(brandKey(brand)==="APPLE"&&sku){
      if(group==="BAND"&&/^APP(?:MTMC2|MTMF2|MU792)FE\/A$/.test(sku)&&/\bSPORT LOOP\b/.test(key(name)))named+=" SPORT LOOP LEGACY 2018";
      if(group==="CONNECTOR"&&sku==="APPMQKJ3ZA/A"&&/\bUSB C CHAGER 1 M\b/.test(key(name)))named+=" MQKJ3 WOVEN CABLE";
      if(group==="KEYBOARD"&&sku==="APPMJQJ3ZA/A"&&/\bMAGIC KEYBRD IPADPRO 11\b/.test(key(name)))named+=" MAGIC KEYBOARD MJQJ3 LEGACY";
      if(appleAudio&&sku==="APPMV7N2ID/A")named+=" AIRPODS 2ND GEN CHARGING CASE";
    }
    if(brandKey(brand)==="MONOCOZZI"&&sku){
      if(group==="CASE"&&/^MZILU-MBP1320-(?:LGRY|CHA)$/i.test(sku)&&/\bMBP 13 2020 TPU BUMPER\b/.test(key(name)))named+=" LUCID HYBRID MBP13";
      if(group==="CONNECTOR"&&/^MZIEST-(?:TC120-GRN|TC-120-CHA)$/i.test(sku)&&/\b(?:LIHGNING|LIGHTNING)\b/.test(key(name)))named+=" ESSENTIALS BRAIDED LIGHTNING 120CM";
      if(group==="CHARGER"&&sku==="MZIESS-30W-EU"&&/\b30 W USB C USB WALL CHARGER\b/.test(key(name)))named+=" ESSENTIALS 30W PPS";
    }
    if(brandKey(brand)==="PITAKA"&&group==="CASE"&&sku&&/^PTAKI1501(?:PA|PMA)$/.test(sku)&&/\bIP15 PRO(?:MAX)? BLACK 600D\b/.test(key(name)))named+=" MAGEZ CASE 4 600D EXACT";
    if(brandKey(brand)==="PIONEER"&&sku&&/^IOE8899510029(?:25|32|49)(?:-D)?$/.test(sku)&&/\bSE S3BT\b/.test(key(name)))named+=" SE S3BT";
    if(brandKey(brand)==="AELEMENTS"&&sku==="AMN4710343472506"&&/\bHUB STAND 7IN1\b/.test(key(name)))return null; // manufacturer EAN is 5-in-1; discrepancy held
    if(brandKey(brand)==="ITSKIN"&&sku==="ITSAPMB-HEMAC-BLCK"&&/\bPERFORMANCE MESS 360\b/.test(key(name)))return null; // official SKU is Hybrid Sleeve, not Performance 360
    if(brandKey(brand)==="FIRSTCHAMPION"&&group==="CONNECTOR"&&sku==="FSCFC-TC2CE-NP120"&&/\bUSB C TO C CABLE 120CM\b/.test(key(name)))named+=" TC2CE NP120 MODEL";
    if(brandKey(brand)==="AVANA"&&group==="CASE"&&/\bPROCOSMIC FROST MAG\b/.test(key(name)))named+=" COSMIC FROST MAG";
    if(brandKey(brand)==="UGREEN"&&group==="CONNECTOR"&&sku==="UGN90480"&&/\bCABLE C TO LIGHTNING COILED 1 5M GRAY\b/.test(key(name)))named+=" UGREEN 90480 EXACT";
    if(brandKey(brand)==="UGREEN"&&group==="CHARGER"&&sku==="UGNCD294"&&/\b45W ADAPTER FAST CHARGER\b/.test(key(name)))named+=" UGREEN CD294";
    if(brandKey(brand)==="XTREM"&&group==="CASE"&&sku&&/^XEMXTM-IP17P(?:M)?-(?:BLK|WHT|ORG)$/.test(sku)&&name.trim().toUpperCase()===sku)named+=" XTREM INSTANT CASE IP17";
    if(brandKey(brand)==="IBACKS"&&group==="BACK SCREEN"&&sku&&/^IBSIP202598[4567]$/i.test(sku)&&/\bIP17(?: AIR| PRO(?: MAX)?)? CAMERA LENS PROTECTOR\b/.test(key(name)))named+=" IP17 LENS PROTECTOR FAMILY";
    if(brandKey(brand)==="MOFT"&&sku==="MOKMDC-4V-SL"&&/\bDATA CONVERTER MINI\b/.test(key(name)))return null;
    if(brandKey(brand)==="MONOCOZZI"&&sku?.toUpperCase()==="MOKMPF-NEO-13"&&/\bPRIVACY ANTIBLUE LIGHT\b/.test(key(name)))return null;
    if(brandKey(brand)==="KATESPADE"&&group==="CASE"&&sku){
      if(sku==="KTSKS052918-05"&&/\bAIRPODS PRO CASE RS GRN CLR GLD\b/.test(key(name)))named+=" KATE SPADE MULTI FLORAL ROSE AIRPODS PRO EXACT";
      if(/^KTSKS05833[24]$/.test(sku)&&/\bIP17 PRO(?: MAX)? TIED W A BOW MGSF\b/.test(key(name)))named+=" KATE SPADE TIED BOW IP17 FAMILY";
      if(/^KTSKS057(?:260|334)$/.test(sku)&&/\bICON PERF BEI MGSF\b/.test(key(name)))named+=" ICON PERFECT BEIGE MAGSAFE";
      if(sku==="KTSKS052916-05"&&/\bAIRPODS PRO CASE BLK WHT GLD\b/.test(key(name)))named+=" MULTI FLORAL BLACK WHITE AIRPODS PRO";
    }
    if(brandKey(brand)==="MONOCOZZI"&&group==="CASE"&&sku&&/^MZILU-10922P-(?:CHA|TAN)$/.test(sku)&&/\bIPAD 10 9 CASE 2022\b/.test(key(name)))named+=" LUCID FOLIO IPAD 10.9 2022 FAMILY";
    if(brandKey(brand)==="ZAGG"&&group==="STYLUS"&&sku==="ZAG840056135482"&&/\bSTYLUS PENCIL GRAY\b/.test(key(name)))named+=" PRO STYLUS 109907068";
    if(brandKey(brand)==="ZAGG"&&group==="CASE"&&sku){
      if(sku==="ZAG840056172210"&&key(name)==="IP14 CLEAR")named+=" CLEAR IPHONE 14 FAMILY";
      if(sku==="ZAG840056172258"&&key(name)==="IP14 CLEAR SNAP")named+=" CLEAR SNAP IPHONE 14 FAMILY";
      if(sku==="ZAG840056172296"&&key(name)==="IP14 IRIDESCENT")named+=" MATTE IRIDESCENT IPHONE 14 FAMILY";
      if(sku==="ZAG702312513"&&/\bIP15 PROMAX CLEAR SNP WHITE\b/.test(key(name)))named+=" ESNTL CLEAR SNAP IPHONE 15 FAMILY";
      if(/^ZAG70231631[12]$/.test(sku)&&/\bESS HAMP SNAP LITE\b/.test(key(name)))named+=" HAMPTON SNAP LITE IPHONE 16 EXACT";
      if(/^ZAG7023163(?:39|40)$/.test(sku)&&/\bSANT(?:A)? CRU[Z]? SNRKS? FOG BLU[E]?\b/.test(key(name)))named+=" SANTA CRUZ SNAP RKS IPHONE 16 EXACT";
      if(sku==="ZAG702312643"&&/\bIP15 PROMAX ST CRZ SNP BLUE\b/.test(key(name)))named+=" SANTA CRUZ SNAP IPHONE 15 FAMILY";
    }
    if(brandKey(brand)==="IBACKS"&&group==="SLEEVE"&&sku){
      if(sku.toUpperCase()==="IBSIP2021853"&&/\bLAVIER SLEEVE FOR MBP MBA 14\b/.test(key(name)))named+=" LAVIER SLEEVE 14 ORIGINAL";
      if(sku.toUpperCase()==="IBSIP1713181"&&/\bLAVIER SLEEVE FOR MACBOOK PRO AIR 13\b/.test(key(name)))named+=" LAVIER SLEEVE 13 FAMILY";
    }
    if(brandKey(brand)==="ZAGG"&&group==="BACK SCREEN"&&sku==="ZAG100115477"&&/\bLENS PRTCR 16 PRO PRO MAX LUX IRID\b/.test(key(name)))named+=" LUXURY LENS IPHONE 16 PRO FAMILY";
    if(brandKey(brand)==="VENTION"&&sku){
      if(group==="EARPHONE"&&/^VNTGBA[BW]AV$/.test(sku)&&/\bECHO LITE EARPHONE JACK 3 5\b/.test(key(name)))named+=" VENTION ECHO LITE GBA EXACT";
      if(group==="EARPHONE"&&/^VNTGBB[BW]AV$/.test(sku)&&/\bECHO LITE EARPHONE TYPE C\b/.test(key(name)))named+=" VENTION ECHO LITE GBB EXACT";
      if(group==="CASE"&&sku==="VNTKUAT0-10"&&/\bCASE IP 13 MAGSAFE\b/.test(key(name)))named+=" CONCISE IMPACT KUAT0-10";
      if(group==="CONNECTOR"&&sku==="VNTBMBHA"&&/\bCOTTONBRAIDED IP TO 3 5MM\b/.test(key(name)))named+=" BMBHA LIGHTNING ADAPTER";
      if(group==="CHARGER"&&sku==="VNTFCDH0-EU"&&/\bDASH SERIES 45W\b/.test(key(name)))named+=" DASH FCDH0-EU 45W";
    }
    if(brandKey(brand)==="ILUV"&&group==="CONNECTOR"&&sku){
      if(sku==="IUV639247745773"&&/\bUSB TYPE C CHARGE CABLE BLACK\b/.test(key(name)))named+=" ILUV ICB57 EXACT";
      if(/^IUV639247747(?:128|135)$/.test(sku)&&/\bUSB C TO LIGHTNING 3FT\b/.test(key(name)))named+=" ICB274 3FT FAMILY";
      if(sku==="IUV639247743786"&&/\bLIGHTNING CABLE BLACK ICB261\b/.test(key(name)))named+=" ICB261 PREMIUM EXACT";
      if(/^IUV639247745(?:193|179|162|186)$/.test(sku)&&/\bLIGHTNING CABLE (?:GREEN|PURPLE|RED|BLUE) ICB263\b/.test(key(name)))named+=" ICB263 HIGH QUALITY FAMILY";
      if(/^IUV639247745(?:919|926)$/.test(sku)&&/\b2IN1 SYNC CHARGE LIGHTNING\b/.test(key(name)))named+=" ICB267 COMBO 2 IN 1 FAMILY";
    }
    if(brandKey(brand)==="MACHINO"&&sku){
      if(group==="FRONT SCREEN"&&/^MHO69772485686(?:13|20|37|44)$/.test(sku)&&/\bIP17(?: AIR| PRO(?: MAX)?)? TPGLASS CLEAR\b/.test(key(name)))named+=" MACHINO CLEAR TEMPERED GLASS IP17 EXACT FAMILY";
      if(group==="CASE"&&/^MHO697908187(?:0977|1004|1035|0960|0991|1028|0953|0984|1011)$/.test(sku)&&/\bIP17(?: PRO(?:MAX)?)? ZARK MAG\b/.test(key(name)))named+=" MACHINO ZARK IP17 EXACT FAMILY";
      if(group==="CASE"&&sku==="MHO6977248565155"&&/\bIP16 FORTRESS CASE CLEAR\b/.test(key(name)))named+=" MACHINO FORTRESS IP16 EXACT";
      if(group==="BAND"&&/^MHO697908187(?:1202|1240|1219|1196|1226|1233)$/.test(sku)&&/\bAW BAND NL WOV 42 49MM\b/.test(key(name)))named+=" MACHINO NYLON WOVEN AW EXACT FAMILY";
    }
    if(brandKey(brand)==="PHILIPS"&&group==="CHARGER"&&sku){
      if(/^PHIDLP5331(?:CB|CW74)$/.test(sku)&&/\bGAN PD 30W QC3 0\b/.test(key(name)))named+=" PHILIPS DLP5331 EXACT FAMILY";
      if(/^PHIDLP4327C[BW]$/.test(sku)&&/\bGAN PD 30W QC3 0\b/.test(key(name)))named+=" PHILIPS DLP4327 EXACT FAMILY";
      if(sku==="PHIDLP5313NB"&&/\bWALL CHARGER DLP5313NB BLACK 45W\b/.test(key(name)))named+=" PHILIPS DLP5313NB EXACT";
      if((sku==="PHIDLP5521C"&&/\bCAR CHARGER 30W\b/.test(key(name)))||(sku==="PHIDLP5521CC"&&/\bCAR CHARGER C TO C\b/.test(key(name))))named+=" PHILIPS DLP5521 CAR FAMILY";
      if(sku==="PHIDLP4525ND"&&/\bULTRA FAST DUAL USB TRAVEL CHARGER\b/.test(key(name)))named+=" PHILIPS DLP4525ND EXACT";
      if(sku==="PHIDLP2557"&&/\bCAR CHARGER PD65W\b/.test(key(name)))named+=" PHILIPS DLP2557 EXACT";
      if(sku==="PHIDLP8310CB"&&/\b3 IN 1 WIRELESS CHARGING\b/.test(key(name)))named+=" PHILIPS DLP8310CB EXACT";
      if(/^PHISPN3351[BW]K$/.test(sku)&&/\bTRAVEL EXT SOCKET FAST CHARGE 20W\b/.test(key(name)))named+=" PHILIPS SPN3351 FAMILY";
      if(sku==="PHIDLP9714CB"&&/\bPD GAN CHARGER 140W\b/.test(key(name)))named+=" PHILIPS DLP9714CB EXACT";
    }
    if(brandKey(brand)==="NODX"&&group==="CONNECTOR"&&sku){
      if((sku==="NOXH03050"&&/\b5 IN 1 MULTI PORT HUB\b/.test(key(name)))||(sku==="NOXH03051"&&/\bXPORT LITE USB HUB 5 IN 1\b/.test(key(name))))named+=" NODX XPORT LITE H0305 FAMILY";
      if(sku==="NOXH04060"&&/\b6 IN 1 MULTI PORT HUB\b/.test(key(name)))named+=" NODX XPORT PLUS H04060 EXACT";
      if(sku==="NOXH05110"&&/\b11 IN 1 MULTI PORT HUB\b/.test(key(name)))named+=" NODX XPORT PRO H05110 EXACT";
    }
    if(brandKey(brand)==="ITSKIN"&&group==="CASE"&&sku){
      if(sku==="ITSAP3P-HBURN-DEBU"&&/\b12 12 PRO HYB SILK DEBU\b/.test(key(name)))named+=" ITSKINS SPECTRUM BOLD IP12 EXACT";
      if(sku==="ITS4894465137557"&&/\bIP14 PROMAX HYB CLR BK TRSP\b/.test(key(name)))named+=" ITSKINS HYBRID R CLEAR IP14PM EXACT";
      if(sku==="ITS4894465593476"&&/\bIP14 PROMAX SPR OMB MAG SMOK\b/.test(key(name)))named+=" ITSKINS SUPREME R OMBRE IP14PM EXACT";
    }
    if(brandKey(brand)==="LYCUS"&&sku){
      if(group==="EARPHONE"&&sku==="LYCDS-AE371"&&/\bLYC PRO BLAZE TWS\b/.test(key(name)))named+=" PRO BLAZE TWS EXACT";
      if(group==="POWERBANK"&&/^LYC(?:471878589(?:2678|2722|2753)|DS-EB1202)$/.test(sku)&&/\bMAGNOFY MAGNETIC PB 10000MAH\b/.test(key(name)))named+=" MAGNOFY 10000MAH FAMILY";
      if(group==="POWERBANK"&&sku==="LYC4718785892067"&&/\bQI2 MAGNETIC WIRLESS PB 10000\b/.test(key(name)))named+=" QI2 MAGNETIC 10000MAH FAMILY";
      if(group==="CONNECTOR"&&sku==="LYC4718785892258"&&/\b7 IN 1 USB C HUB\b/.test(key(name)))named+=" LYCUS 7 IN 1 USB C HUB EXACT";
    }
    if(brandKey(brand)==="JBL"&&group==="SPEAKER"&&sku){
      if(sku==="JBL50036399548"&&key(name)===key(sku))named+=" JBL PARTYBOX CLUB 120 EXACT";
      if((sku==="JBL50036398664-D"&&key(name)===key(sku))||(sku==="JBLPBOTGESAS2"&&/\bJBL PB OTG ESAS2\b/.test(key(name))))named+=" JBL PARTYBOX OTG ESSENTIAL EXACT";
    }
    if(brandKey(brand)==="ROLLINGSQUARE"&&group==="CONNECTOR"&&sku==="RSQBCC2R"&&/\bUSB C TO USB C 60W 2 METERS\b/.test(key(name)))named+=" BCC2R 60W BRAIDED";
    if(brandKey(brand)==="RAPTIC"&&group==="CASE"&&sku){
      // Official AU Air Wallet lists the same named family and both colours, without local SKU mapping.
      if((sku==="RPC498722"&&key(name)==="RPC AIR MAGSAFE WALLET STAND BEIGE")||(sku==="RPC498708"&&key(name)==="RPC AIR MAGSAFE WALLET STAND BLACK"))named+=" RAPTIC AIR WALLET STAND FAMILY";
      if(/^RPC403(?:290|191)$/.test(sku)&&/\bIP16 PRO(?:MAX)? AIR MAGSAFE SILVER\b/.test(key(name)))named+=" RAPTIC AIR MAGSAFE IP16 FAMILY";
      if(/^RPC(?:425209|441438)$/.test(sku)&&/\bIPAD (?:PRO 11|10 9) SMARTSTYLE BLACK\b/.test(key(name)))named+=" RAPTIC SMARTSTYLE IPAD FAMILY";
    }
    if(brandKey(brand)==="MUTUALL"&&group==="PHONE CASE"&&sku){
      // Importer's supplier model and collection explicitly state Bumpy Solid; do not infer the Clear variant from its conflicting page title.
      if(/^MUUM-IP16P(?:M)?-BS-(?:MB|RG|MS|SG)$/.test(sku)&&/\bBUMPY SOLID MGSF\b/.test(key(name)))named+=" MUTURAL BUMPY SOLID IP16 FAMILY";
      if(/^MUUMX-IP18P(?:M)?-AS-(?:PUR|MBL|PU|MB)$/.test(sku)&&/\bAIR SHIELD MGSF\b/.test(key(name)))named+=" MUTURAL AIR SHIELD IP18 FAMILY";
      if(/^MUUM-IP18P(?:M)?-GS-(?:NGB|KIW|ABB|MLO)$/.test(sku)&&/\bGRAF MGSF\b/.test(key(name)))named+=" MUTURAL GRAFFITI IP18 FAMILY";
      if(/^MUUM-IP18(?:P|PM|MP)-THC-(?:NBL|WHT|PNK|NB|WH|PN)$/.test(sku)&&/\bCATS MGSF\b/.test(key(name)))named+=" MUTURAL THE CAT IP18 FAMILY";
      if(/^MUUM-IP18(?:P|PM|MP)-THD-(?:NBL|WHT|PNK|NB|WH|PN)$/.test(sku)&&/\bDOGS MGSF\b/.test(key(name)))named+=" MUTURAL THE DOG IP18 FAMILY";
      if(/^MUUM-IP18P(?:M)?-FS-(?:WHT|PNK|BLU)$/.test(sku)&&/\bFLOWERS MGSF\b/.test(key(name)))named+=" MUTURAL FLOWER IP18 FAMILY";
      if(/^MUUM-IP17P(?:M)?-ISS-(?:GR|DB)$/.test(sku)&&/\bICESEN MGSF\b/.test(key(name)))named+=" MUTURAL ICESENSE IP17 FAMILY";
    }
    if(brandKey(brand)==="MONOCOZZI"&&group==="CASE"&&sku){
      if(sku==="MZILU-MBA1321-CHA"&&/\bMBA 13 2021 BUMPER\b/.test(key(name)))named+=" LUCID LU-MBA1321-CHA";
      if(sku==="MZILU-IPAD102-CHA"&&/\bIPAD 10 2 ORIGAMI\b/.test(key(name)))named+=" LUCID LU-IPAD102-CHA";
      if(sku==="MZILU-6122-TRANS"&&/\bIP14 SHOCKPROOF CASE\b/.test(key(name)))named+=" LUCID LU-6122-TRANS";
      if(sku==="MZILU-MINI6BC-CHA"&&/\bIPAD MINI 6 2021 BACK COVER\b/.test(key(name)))named+=" LUCID LU-MINI6BC-CHA";
      if(sku==="MZILS-MBP1320-CLR"&&/\bLUCID SLIM TRANSPARANT CASE FOR MBP13\b/.test(key(name)))named+=" LUCID SLIM MBP13 FAMILY";
    }
    if(brandKey(brand)==="TORRAS"&&group==="CASE"&&sku){
      if(/^T0RLIPH186[39]PTP1$/.test(sku)&&/\bO1S TRANSPARANT\b/.test(key(name)))named+=" O1S CLEAR IP18 FAMILY";
      if(/^T0RX00RP135A00007[0124]$|^T0RX00RP135A000069$/.test(sku)&&/\bO1S MAG STAND\b/.test(key(name)))named+=" O1S IP17 FAMILY";
      if(/^T0RAIPH186[39]PTP1$/.test(sku)&&/\bLPRO TRANSPARANT\b/.test(key(name)))named+=" LPRO CLEAR IP18 FAMILY";
      if(/^T0RX00RP147E00006[12]$/.test(sku)&&/\bQPRO MAG (?:STD|STAND) DARK BLUE\b/.test(key(name)))named+=" QPRO RP147E FAMILY";
    }
    if(brandKey(brand)==="CASESTUDI"&&sku){
      if(group==="CASE"&&/^CTUCS-WT-PRM-(?:41|45)-(?:VB|CB|CN)$/.test(sku)&&/\bAPPLE WATCH 7 CASE\b/.test(key(name)))named+=" PRISMART WATCH 41 45 FAMILY";
      if(group==="CASE"&&sku==="CTU4895264402006"&&/\bCASESTUDI IP DUO CLR\b/.test(key(name)))named+=" EXPLORER DUO CLEAR";
      if(group==="CASE"&&sku==="CTU4895264401214"&&/\bCTU AP 4 CAT PARTY\b/.test(key(name)))named+=" CAST PATTERISSE AIRPODS 4";
      if(casestudiDock)named+=" STANDOCK WATCH PC GAME";
    }
    if(brandKey(brand)==="UNIQ"&&sku){
      if(group==="CASE"&&/^UNQ888646367(?:3980|3997)$/.test(sku)&&/\bHUSK PRO MACPRO13 2022 MATTE (?:CLEAR|GREY)\b/.test(key(name)))named+=" HUSK PRO CLARO MBP13 LEGACY EXACT";
      if(group==="CASE"&&sku==="UNQNPDP11-CAMPNK"&&/\bIPAD PRO 11 PEONY PINK\b/.test(key(name)))named+=" CAMDEN IPAD PRO 11 PEONY LEGACY EXACT";
      if(group==="CASE"&&sku==="UNQIP13PHYB-LPXLUC"&&/\bIP13 PROLIFEPRO XTREME TINSEL\b/.test(key(name)))named+=" LIFEPRO XTREME TINSEL IP13PRO LEGACY EXACT";
      if(group==="CASE"&&/^UNQ888646368(?:5105|5112|5273|5280|5570|5587)$/.test(sku)&&/\bAIR FENDER\b/.test(key(name)))named+=" AIR FENDER ID IPHONE 15 FAMILY";
      if(group==="CASE"&&(/^(?:UNQMP13PR|UNQMA13AR|UNQMP14|UNQMP16)-VENFGRY$/.test(sku)||sku==="UNQ8886463683248")&&/\b(?:VENTURE|MBP|MBA13)\b/.test(key(name)))named+=" VENTURE HYBRID MACBOOK FAMILY";

      if(/^UNQ489526440(?:2136|1214|2143|2167)$/.test(sku)&&/^CTU /.test(key(name)))return null; // exact duplicate CaseStudi articles, unresolved master brand
      if(group==="BACK SCREEN"&&/^UNQ888646369(?:0345|0352|0369|0376|0383|0390)$/.test(sku)&&/\bOPTIX IPH16PRO MAX CAMERA LENS\b/.test(key(name)))named+=" OPTIX ALUGUARD IPHONE 16 PRO MAX FAMILY";
      if(group==="BAND"&&/^UNQ(?:40|44)MM-ASP(?:GRN|GRY|OBLU|PNK)$/.test(sku)&&/\bBRAIDED STRAP\b/.test(key(name)))named+=" ASPEN BRAIDED LOOP";
      if(group==="CASE"&&sku==="UNQPDM6-CAMPUR"&&/\bIPAD MINI LAVENDER\b/.test(key(name)))named+=" CAMDEN IPAD MINI";
    }
    if(brandKey(brand)==="VENTION"&&group==="CONNECTOR"&&sku&&/^VNTTAAH[DF]$/.test(sku)&&/\bCOTTON BRAIDED C TO C\b/.test(key(name)))named+=" TAA USB C 3 1";
    if(brandKey(brand)==="BELKIN"&&sku){
      const code=sku.trim().toUpperCase(),n=key(name);
      if(group==="CONNECTOR"&&/^LKNCAB(?:0|O)03BT1M(?:WH|BK)$/.test(code)&&/\bPVC C(?: TO)? C\b/.test(n))named+=" CAB003";
      if(group==="CONNECTOR"&&/^LKNCAA004BT1M(?:WH|BK)$/.test(code)&&/\bLIGHTNING CONNECTOR\b/.test(n))named+=" CAA004";
      if(group==="POWERBANK"&&/^LKNBPB011BT(?:BK|BL|RG)$/.test(code)&&/\bPOWERBANK 10K MAH\b/.test(n))named+=" BPB011";
    }
    if(brandKey(brand)==="SPECK"&&group==="CASE"&&sku==="SEK150194-9322"&&/\bFOLIO NAVY GREY\b/.test(key(name)))named+=" BALANCE FOLIO 150194";
    if(brandKey(brand)==="PAPERLIKE"&&group==="FRONT SCREEN"&&sku&&/^PKEPL3SS-(?:11-24|10-24|10-22|13-24)$/.test(sku)&&/^PLK SCREEN PROT IPAD/.test(key(name)))named+=" PAPERLIKE 3 SINGLE SHEET";
    if(brandKey(brand)==="KORA"&&group==="FRONT SCREEN"&&sku&&/^KOATGF-IP15(?:PL|PM|P)?$/.test(sku)&&/^KORA FOR IPHONE 15/.test(key(name)))named+=" KORA FULL CLEAR IPHONE 15";
    const canonical=canonicalProductName(named,brandKey(brand),group);
    const ranked=options.map(row=>({row,score:matchScore(row,canonical)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
    const uniqueSeries=ranked[0]&&(!ranked[1]||ranked[0].score>ranked[1].score||ranked[0].row[4]===ranked[1].row[4]);
    // For ambiguous or unmatched products, use only an explicitly generic brand/category row.
    const generics=options.filter(r=>!r[3]);
    const distinct=new Set(generics.map(r=>r[4]));
    const selected=uniqueSeries?ranked[0].row:distinct.size===1?generics[0]:null;
    if(!selected)return null;
    let points=normalizeBenefitPoints(selected[4],selected[5]);
    if(brandKey(brand)==="APPLE"&&group==="CASE"&&!/\bIPHONE (?:16|17|18)\b/.test(key(name))) points=points.filter(p=>!/camera control/i.test(p));
    return points.length?{level:uniqueSeries?"series":"category",label:uniqueSeries?selected[2]:selected[0]+" · "+selected[2],points}:null;
  };
}
