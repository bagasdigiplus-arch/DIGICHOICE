import type * as XLSX from 'xlsx';
export const SHARED_UPLOAD_MAX_SHEETS=100,SHARED_UPLOAD_MAX_ROWS=60_000,SHARED_UPLOAD_MAX_CELLS=4_000_000;
export class SharedWorkbookLimitError extends Error{}
const reject=(why:string):never=>{throw new SharedWorkbookLimitError(`Workbook tidak aman atau melebihi batas: ${why}.`);};
// ZIP central directory preflight before SheetJS allocates/decompresses XML. Never extract paths.
export function assertSpreadsheetContainer(buffer:ArrayBuffer,fileName:string){
 const d=new DataView(buffer);if(buffer.byteLength<4)return reject('file kosong');const zip=d.getUint32(0,true)===0x04034b50;
 if(/\.xlsx$/i.test(fileName)&&!zip)return reject('penampung XLSX tidak valid');if(!zip)return;
 let end=-1;for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65557);i--)if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===buffer.byteLength){end=i;break;}
 if(end<0)return reject('direktori ZIP tidak valid');const count=d.getUint16(end+10,true),size=d.getUint32(end+12,true),offset=d.getUint32(end+16,true);
 if(!count||count>1024||d.getUint16(end+4,true)||d.getUint16(end+6,true)||d.getUint16(end+8,true)!==count||offset+size!==end)return reject('ZIP multi-disk/ZIP64 atau direktori salah');
 let pos=offset,total=0;for(let i=0;i<count;i++){
  if(pos+46>end||d.getUint32(pos,true)!==0x02014b50)return reject('entri ZIP tidak valid');const flags=d.getUint16(pos+8,true),method=d.getUint16(pos+10,true),compressed=d.getUint32(pos+20,true),expanded=d.getUint32(pos+24,true),len=d.getUint16(pos+28,true),extra=d.getUint16(pos+30,true),comment=d.getUint16(pos+32,true),local=d.getUint32(pos+42,true);pos+=46+len+extra+comment;
  if(flags&1||![0,8].includes(method)||compressed===0xffffffff||expanded>32*1024*1024||pos>end||local+30>offset||d.getUint32(local,true)!==0x04034b50||local+30+d.getUint16(local+26,true)+d.getUint16(local+28,true)+compressed>offset)return reject('entri ZIP terenkripsi, terlalu besar, atau rusak');
  total+=expanded;if(total>96*1024*1024||(compressed>0&&expanded/compressed>1000))return reject('ekspansi ZIP terlalu besar');
 }
 if(pos!==end)return reject('ukuran direktori ZIP tidak cocok');
}
export function assertSharedWorkbookBounds(workbook:XLSX.WorkBook,decodeRange:(s:string)=>XLSX.Range){
 if(workbook.SheetNames.length>SHARED_UPLOAD_MAX_SHEETS)return reject(`${workbook.SheetNames.length} tab`);let cells=0,rows=0,mergeCells=0;
 for(const name of workbook.SheetNames){const sh=workbook.Sheets[name],ref=sh?.['!ref'];if(ref){const r=decodeRange(ref),height=r.e.r-r.s.r+1,width=r.e.c-r.s.c+1;if(height<1||width<1||r.e.r>=SHARED_UPLOAD_MAX_ROWS||r.e.c>=300)return reject('dimensi tab');rows+=height;cells+=height*width;if(rows>SHARED_UPLOAD_MAX_ROWS||cells>SHARED_UPLOAD_MAX_CELLS)return reject('total baris/sel');}
  for(const m of sh?.['!merges']||[]){if(m.s.r<0||m.s.c<0||m.e.r<m.s.r||m.e.c<m.s.c||m.e.r>=SHARED_UPLOAD_MAX_ROWS||m.e.c>=300)return reject('rentang merge');mergeCells+=(m.e.r-m.s.r+1)*(m.e.c-m.s.c+1);if(mergeCells>1_000_000)return reject('merge terlalu besar');}
 }
}
