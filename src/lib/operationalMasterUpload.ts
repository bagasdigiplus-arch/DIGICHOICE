// Operational uploads must not republish an entire browser-local product catalog.
const allowed=new Set(["bankPromos","bnplProviders","tradeInDevices","ccBnplTable"]);
export function mergeOperationalMasterUpload(prior:Record<string,unknown>,patch:unknown):Record<string,unknown>{
  if(!patch||typeof patch!=="object"||Array.isArray(patch))throw Error("Format upload operasional tidak valid.");
  const entries=Object.entries(patch);
  if(!entries.length||entries.some(([key])=>!allowed.has(key)))throw Error("Upload operasional hanya boleh mengubah Promo Bank, BNPL atau Trade-in.");
  for(const [key,value] of entries){
    if(key==="ccBnplTable"){
      const table=value as {headers?:unknown[];rows?:unknown[]}|null;
      if(!table||!Array.isArray(table.headers)||!table.headers.length||!Array.isArray(table.rows)||!table.rows.length)throw Error("Tabel promo bank kosong.");
    }else if(!Array.isArray(value)||!value.length)throw Error("File upload kosong; data sebelumnya dipertahankan.");
  }
  return {...prior,...Object.fromEntries(entries)};
}
