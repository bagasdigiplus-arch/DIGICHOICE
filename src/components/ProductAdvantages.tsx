"use client";

import { useEffect, useState } from "react";
import source from "@/data/accessoryAdvantages.json";
import { makeAccessoryAdvantagesLookup, validateAdvantageRows, type AdvantageInput } from "@/lib/accessoryAdvantages";

const snapshot = makeAccessoryAdvantagesLookup(validateAdvantageRows(source) || []);
let lookup = snapshot;
let lastAttempt = 0;
let inflight: Promise<void> | undefined;
const refresh = () => {
  if (process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production") return Promise.resolve();
  if (inflight) return inflight;
  if (Date.now() - lastAttempt < 5*60_000) return Promise.resolve();
  lastAttempt = Date.now();
  inflight = fetch("/api/accessory-advantages", {cache: "no-store"})
    .then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      const rows = result.ok && validateAdvantageRows(result.rows);
      if (rows) lookup = makeAccessoryAdvantagesLookup(rows);
    }).catch(()=>{}).finally(()=>{inflight=undefined;});
  return inflight;
};
type Props = AdvantageInput & { expanded?: boolean };
export default function ProductAdvantages({brand,category,name,sku,expanded=false}:Props) {
  const [,setRevision]=useState(0);
  useEffect(()=>{
    // Catalog cards mount together. Share at most one refresh request and retain the
    // known-good snapshot without blocking POS; no public data request.
    let alive=true;
    void refresh().then(()=>{if(alive)setRevision(r=>r+1);});
    return ()=>{alive=false;};
  },[]);
  const match=lookup({brand,category,name,sku});
  const points=match?.points||[];
  if(!points.length)return expanded?<section className="rounded-xl border border-slate-200 p-3 text-left"><h4 className="text-xs font-extrabold">Keunggulan Produk</h4><p className="mt-1 text-xs text-slate-500">Belum ada referensi spesifik; cek spesifikasi SKU.</p></section>:<p className="text-[11px] text-slate-500">Keunggulan belum terverifikasi</p>;
  // A category match is not evidence of the actual SKU's features.
  // Do not show generic bullets as product specifications.
  if(match?.level==="category"){
    const notice=/^APPLECARE(?:PLUS|\+)?$/.test((brand||"").replace(/\s+/g,"").toUpperCase())?"Referensi keluarga layanan; cek manfaat dan ketentuan plan yang dipilih.":"Spesifikasi seri belum terverifikasi; cek SKU sebelum memberi informasi ke pelanggan.";
    return expanded?<section className="rounded-xl border border-slate-200 p-3 text-left"><h4 className="text-xs font-extrabold">Keunggulan Produk</h4><p className="mt-1 text-xs text-slate-500">{notice}</p></section>:<p className="text-[11px] text-slate-500">{notice}</p>;
  }
  const description=match?.level==="series"?("Referensi seri: "+match.label+" · cek varian."):"";
  const list=<>{description&&<p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{description}</p>}<ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs font-medium leading-relaxed text-slate-700 dark:text-slate-200">{points.map((point,i)=><li key={i}>{point}</li>)}</ul></>;
  return expanded?<section data-testid="product-advantages" className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-left dark:border-emerald-800 dark:bg-emerald-950/30"><h4 className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">Keunggulan Produk</h4>{list}</section>:<details data-testid="product-advantages" className="mt-1 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 text-left dark:border-emerald-800 dark:bg-emerald-950/30"><summary className="cursor-pointer text-xs font-bold text-emerald-800 dark:text-emerald-300">Keunggulan Produk</summary>{list}</details>;
}
