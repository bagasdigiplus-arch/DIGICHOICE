// Versioned, lossless column encoding for the large master catalog. No compression API
// dependency (including older Safari). Only JSON-compatible values are transmitted.
export const MASTER_WIRE_VERSION = 1;
export const MASTER_WIRE_LIMIT = 4_000_000;
type Table = { columns: string[][]; rows: unknown[][] };
export type MasterWire = { version: 1; fields: Record<string, unknown>; tables: Record<string, Table> };
const isRecord=(v:unknown):v is Record<string,unknown> => Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const unsafe=(k:string)=>['__proto__','prototype','constructor'].includes(k);
export function encodeMasterWire(bundle:Record<string,unknown>):MasterWire {
 const fields:Record<string,unknown>={},tables:Record<string,Table>={};
 for(const [k,v] of Object.entries(bundle)){
  if(unsafe(k))throw Error('Invalid master field');
  if(Array.isArray(v)&&v.length>0&&v.every(isRecord)){
   const columns:string[][]=[],ids=new Map<string,number>(),rows:unknown[][]=[];
   for(const row of v as Record<string,unknown>[]){
    const keys=Object.keys(row).filter(key=>row[key]!==undefined);
    if(keys.some(unsafe))throw Error('Invalid master column');
    const sig=JSON.stringify(keys);let id=ids.get(sig);
    if(id===undefined){id=columns.length;ids.set(sig,id);columns.push(keys);}
    rows.push([id,...keys.map(key=>row[key])]);
   }
   tables[k]={columns,rows};
  }else fields[k]=v;
 }
 return {version:1,fields,tables};
}
export function decodeMasterWire(raw:unknown):Record<string,unknown>{
 if(!isRecord(raw)||raw.version!==1||!isRecord(raw.fields)||!isRecord(raw.tables))throw Error('Format master bersama tidak valid.');
 const result:Record<string,unknown>={};
 for(const [k,v] of Object.entries(raw.fields)){if(unsafe(k))throw Error('Invalid master field');result[k]=v;}
 for(const [k,table] of Object.entries(raw.tables)){
  if(unsafe(k)||Object.prototype.hasOwnProperty.call(result,k)||!isRecord(table)||!Array.isArray(table.columns)||!Array.isArray(table.rows))throw Error('Invalid master table');
  const columns=table.columns as unknown[];if(columns.some(keys=>!Array.isArray(keys)||keys.some(key=>typeof key!=='string'||unsafe(key))||new Set(keys).size!==keys.length))throw Error('Invalid master columns');
  result[k]=table.rows.map(row=>{
   if(!Array.isArray(row)||!Number.isSafeInteger(row[0])||row[0]<0||row[0]>=columns.length)throw Error('Invalid master row');
   const keys=columns[row[0]] as string[];if(row.length!==keys.length+1)throw Error('Incomplete master row');
   return Object.fromEntries(keys.map((key,i)=>[key,row[i+1]]));
  });
 }
 return result;
}
