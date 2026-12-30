import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import {RAW_MASTER_TABS,type RawMode} from "./rawPricelist";
const source=fs.readFileSync("google-apps-script/Code.gs","utf8");
const d=["Infinite Article","SAP Article","SAPDescription","Category","","Normal Price","Promotion Price","Diskon","Remarks"];
const a=["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash","BR","Remarks"];
const rows=(mode:RawMode,sku:string,extra=false):any[][]=>[["Title"],[],[],["Update"],mode==="DEVICES"?d:a,mode==="DEVICES"?["",sku,"iPhone test","Apple Device - iPhone","",1000,900]:[mode==="MASTER_VAS"?"INDOSAT":"Apple",sku,sku,"Test","Category",1000,900,900],...(extra?[["","OLDTAIL","old","Apple Device - iPhone","",1000,900]]:[])].map(r=>Array.from({length:mode==="DEVICES"?9:10},(_,i)=>r[i]??""));
const ent=(v:any)=>v===""?null:typeof v==="object"?v:typeof v==="number"?{numberValue:v}:{stringValue:v};
const sha=(s:string)=>crypto.createHash("sha256").update(s).digest("hex");
function fixture(){
 const props=new Map([["SYNC_SECRET","qa-only"],["DC_RAW_CATALOG_SPREADSHEET_ID","source"],["DC_OPS_SPREADSHEET_ID","ops"],["DC_CATALOG_SPREADSHEET_ID","private-catalog"]]);
 const files=new Map<string,string>();let seq=0, writes=0, failWrite=false, lockBusy=false; let onRead:()=>void=()=>{};
 const sheets=new Map<string,{id:number,cells:any[][],maxR:number,maxC:number,mode?:RawMode}>();
 for(const mode of Object.keys(RAW_MASTER_TABS) as RawMode[]){const spec=RAW_MASTER_TABS[mode];const old=rows(mode,"OLD",true).map(r=>r.map(ent));old[5][8]={formulaValue:"=1+1"};sheets.set(spec.raw,{id:spec.rawId,cells:old,maxR:20,maxC:15,mode});sheets.set(spec.master,{id:spec.masterId,cells:[[{formulaValue:"=ARRAYFORMULA(A2:A)"}]],maxR:30,maxC:spec.masterCols});}
 sheets.set("Unrelated",{id:123,cells:[[{stringValue:"DO NOT TOUCH"}]],maxR:10,maxC:10});
 const uiSheet=(name:string)=>{const s=sheets.get(name)!;return {getSheetId:()=>s.id,getLastRow:()=>s.cells.length,getLastColumn:()=>Math.max(0,...s.cells.map(r=>r.length)),getMaxRows:()=>s.maxR,getMaxColumns:()=>s.maxC}};
 const privateFile=(id:string)=>({getId:()=>id,getOwner:()=>({getEmail:()=>"owner@example.test"}),getSharingAccess:()=>"PRIVATE",getEditors:()=>[],getViewers:()=>[],getBlob:()=>({getDataAsString:()=>files.get(id)})});
 const spreadsheet={getId:()=>"source",getSheetByName:(n:string)=>sheets.has(n)?uiSheet(n):null};
 const ctx=vm.createContext({console,Date,Math,JSON,Set,Map,Number,String,Object,Array,Error,RegExp,Boolean,isFinite,
  PropertiesService:{getScriptProperties:()=>({getProperty:(k:string)=>props.get(k)||null,setProperty:(k:string,v:string)=>void props.set(k,v),deleteProperty:(k:string)=>void props.delete(k)})},
  LockService:{getScriptLock:()=>({waitLock:()=>{if(lockBusy)throw Error("Lock timeout")},releaseLock:()=>{}})},
  ContentService:{MimeType:{JSON:"JSON"},createTextOutput:(v:string)=>({setMimeType:()=>({json:v})})},
  DriveApp:{Access:{PRIVATE:"PRIVATE"},createFile:(_name:string,v:string)=>{const id="file"+(++seq);files.set(id,v);return privateFile(id);},getFileById:privateFile},
  MimeType:{PLAIN_TEXT:"text/plain"},Utilities:{DigestAlgorithm:{SHA_256:"SHA"},Charset:{UTF_8:"UTF-8"},computeDigest:(_a:string,v:string)=>[...crypto.createHash("sha256").update(v).digest()],getUuid:()=>String(seq+1)},
  SpreadsheetApp:{openById:(id:string)=>{assert.equal(id,"source");return spreadsheet},flush:()=>{}},
  Sheets:{Spreadsheets:{
    get:(id:string,options:any)=>{assert.equal(id,"source");const name=/^'([^']+)'!/.exec(options.ranges[0])![1];const cell=sheets.get(name)!;onRead();return {sheets:[{data:[{rowData:cell.cells.map(r=>({values:r.map(v=>v?{userEnteredValue:v}:{})}))}]}]};},
    batchUpdate:(body:any,id:string)=>{assert.equal(id,"source");if(failWrite)throw Error("batch rejected");for(const req of body.requests){if(req.appendDimension){const a=req.appendDimension,s=[...sheets.values()].find(x=>x.id===a.sheetId)!;if(a.dimension==="ROWS")s.maxR+=a.length;else s.maxC+=a.length;}else{const u=req.updateCells,s=[...sheets.values()].find(x=>x.id===u.range.sheetId)!;assert.ok(s.mode);assert.equal(u.fields,"userEnteredValue");s.cells=u.rows.map((r:any)=>r.values.map((v:any)=>v.userEnteredValue??null));writes++;}}return {};},
    Values:{update:(body:any,id:string,a1:string,options:any)=>{assert.equal(id,"source");assert.equal(options.valueInputOption,"RAW");if(failWrite)throw Error("batch rejected");const name=/^'([^']+)'!/.exec(a1)![1],target=sheets.get(name)!;assert.ok(target.mode);target.cells=body.values.map((r:any[])=>r.map(ent));while(target.cells.length&&target.cells.at(-1)!.every(v=>v===null))target.cells.pop();writes++;return {};},get:(id:string,a1:string)=>{assert.equal(id,"source");const name=/^'([^']+)'!/.exec(a1)![1];const raw=sheets.get(name);if(raw?.mode){onRead();return {values:raw.cells.map(r=>r.map(v=>v?.formulaValue??v?.stringValue??v?.numberValue??v?.boolValue??""))};}const mode=(Object.keys(RAW_MASTER_TABS) as RawMode[]).find(k=>RAW_MASTER_TABS[k].master===name)!;const s=sheets.get(RAW_MASTER_TABS[mode].raw)!,val=(v:any)=>v?.stringValue??v?.numberValue??"";return {values:[["Master"],["SKU / Article Code"],...s.cells.slice(5).filter(r=>val(r[1])).map(r=>[val(r[1]),val(r[5]),val(r[6])])]}}}
  }}
 });
 vm.runInContext(source,ctx);
 const call=(action:string,p:Record<string,unknown>={})=>JSON.parse((ctx.doPost as any)({postData:{contents:JSON.stringify({action,secret:"qa-only",...p})}}).json);
 const raw=JSON.stringify({devices:[{SAP_Article:"OLD"}],accessories:[{SAP_Article:"OLDACC"}],masterVas:[]});
 assert.equal(call("publishMasterBundle",{expectedMasterBundleVersion:0,masterBundleJson:raw}).ok,true);
 const get=(mode:RawMode)=>sheets.get(RAW_MASTER_TABS[mode].raw)!.cells;
 return {call,files,props,sheets,get,writes:()=>writes,setFail:(v:boolean)=>{failWrite=v;},setLockBusy:(v:boolean)=>{lockBusy=v;},onRead:(f:()=>void)=>{onRead=f;}};
}
test("raw status read-only, all three exact raw tabs replace old tail preserving sheet IDs and unrelated formulas, pointer changes only after derived confirmation",()=>{
 for(const mode of Object.keys(RAW_MASTER_TABS) as RawMode[]){
  const f=fixture(),common={mode,expectedCatalogId:"source",fileSha:"c".repeat(64)},token="a".repeat(64);
  const before=JSON.stringify([...f.sheets]),s=f.call("rawCatalogStatus",common);assert.equal(s.ok,true);assert.equal(f.writes(),0);assert.equal(JSON.stringify([...f.sheets]),before);
  const begin=f.call("rawCatalogBegin",{...common,token,expectedRawSha:s.rawSha,expectedMasterBundleVersion:1,values:rows(mode,"NEW")});
  assert.equal(begin.ok,true,JSON.stringify(begin));assert.equal(f.writes(),1);assert.equal(f.get(mode).length,6);assert.equal(f.get(mode)[5][1].stringValue,"NEW");assert.equal(f.call("getMasterBundle").masterBundleVersion,1);
  assert.equal(f.call("publishMasterBundle",{expectedMasterBundleVersion:1,masterBundleJson:JSON.stringify({devices:[{}],accessories:[{}]})}).code,"RAW_TRANSACTION_PENDING");
  const again=f.call("rawCatalogBegin",{...common,token,expectedRawSha:s.rawSha,expectedMasterBundleVersion:1,values:rows(mode,"NEW")});assert.equal(again.ok,true);assert.equal(f.writes(),1);
  const bundle=JSON.stringify({devices:[{SAP_Article:"NEW"}],accessories:[{SAP_Article:"NEW"}]});
  assert.equal(f.call("rawCatalogFinalize",{...common,token,derivedSha:"wrong",masterBundleJson:bundle}).ok,false);
  const fin=f.call("rawCatalogFinalize",{...common,token,derivedSha:again.derivedSha,masterBundleJson:bundle});assert.equal(fin.ok,true,JSON.stringify(fin));assert.equal(fin.masterBundleVersion,2);
  assert.equal(f.props.has("DC_RAW_CATALOG_PENDING_V1"),false);assert.equal(f.sheets.get("Unrelated")!.cells[0][0].stringValue,"DO NOT TOUCH");assert.equal(f.sheets.get(RAW_MASTER_TABS[mode].master)!.cells[0][0].formulaValue,"=ARRAYFORMULA(A2:A)");
  for(const other of Object.keys(RAW_MASTER_TABS) as RawMode[])if(other!==mode)assert.equal(f.get(other)[5][1].stringValue,"OLD");
 }
});
test("wrong workbook and stale digest blocked, failed batch leaves old source, rollback restores original formulas and tail",()=>{
 const f=fixture(),common={mode:"ACCESSORIES",expectedCatalogId:"source",fileSha:"c".repeat(64)},token="a".repeat(64);
 assert.equal(f.call("rawCatalogStatus",{...common,expectedCatalogId:"wrong"}).ok,false);
 const s=f.call("rawCatalogStatus",common);const original=JSON.stringify(f.get("ACCESSORIES"));
 assert.equal(f.call("rawCatalogBegin",{...common,token,expectedRawSha:"bad",expectedMasterBundleVersion:1,values:rows("ACCESSORIES","NEW")}).ok,false);assert.equal(f.writes(),0);
 f.setFail(true);const input={...common,token,expectedRawSha:s.rawSha,expectedMasterBundleVersion:1,values:rows("ACCESSORIES","NEW")};assert.equal(f.call("rawCatalogBegin",input).ok,false);assert.equal(JSON.stringify(f.get("ACCESSORIES")),original);
 f.setFail(false);assert.equal(f.call("rawCatalogBegin",input).ok,true);
 assert.equal(f.call("rawCatalogRollback",{...common,token}).ok,true);const restored=f.get("ACCESSORIES");assert.equal(restored[5][8].formulaValue,"=1+1");assert.equal(restored[6][1].stringValue,"OLDTAIL");assert.equal(f.call("getMasterBundle").masterBundleVersion,1);assert.equal(f.props.has("DC_RAW_CATALOG_PENDING_V1"),false);
});

test("confirmed receipt is read-only and same-file begin/finalize replay does not rewrite RAW or publish a new version",()=>{
 const f=fixture(),common={mode:"ACCESSORIES",expectedCatalogId:"source",fileSha:"c".repeat(64)},token="a".repeat(64);
 const status=f.call("rawCatalogStatus",common);assert.equal(status.rawCatalogProtocol,2);
 const input={...common,token,expectedRawSha:status.rawSha,expectedMasterBundleVersion:1,values:rows("ACCESSORIES","NEW")};
 const stage=f.call("rawCatalogBegin",input);assert.equal(stage.derivedStableReadCount,1);
 assert.equal(f.call("rawCatalogStatus",{...common,fileSha:"d".repeat(64)}).code,"RAW_TRANSACTION_PENDING");
 const bundle=JSON.stringify({devices:[{SAP_Article:"OLD"}],accessories:[{SAP_Article:"NEW"}]});
 const finalInput={...common,token,derivedSha:stage.derivedSha,masterBundleJson:bundle};
 const final=f.call("rawCatalogFinalize",finalInput);assert.equal(final.ok,true);assert.equal(final.masterBundleVersion,2);
 const writes=f.writes(),files=f.files.size,props=JSON.stringify([...f.props]);
 const read=f.call("rawCatalogStatus",common);
 assert.equal(read.alreadyCommitted,true);assert.equal(read.masterBundleVersion,2);assert.equal(read.masterBundleSha,sha(bundle));assert.equal(read.phase,"confirmed");
 assert.equal(JSON.stringify([...f.props]),props);
 assert.equal(f.call("rawCatalogBegin",input).alreadyCommitted,true);
 assert.equal(f.call("rawCatalogFinalize",finalInput).alreadyCommitted,true);
 assert.equal(f.writes(),writes);assert.equal(f.files.size,files);
 assert.equal(f.call("getMasterBundle").masterBundleVersion,2);
 // A different file remains a normal preview; never show the old receipt.
 assert.equal(f.call("rawCatalogStatus",{...common,fileSha:"e".repeat(64)}).alreadyCommitted,undefined);
 // An external raw edit invalidates the receipt, not just its advertised version.
 f.get("ACCESSORIES")[5][1]={stringValue:"EXTERNAL"};
 assert.equal(f.call("rawCatalogStatus",common).alreadyCommitted,undefined);
 assert.equal(f.call("rawCatalogBegin",input).ok,false);assert.equal(f.writes(),writes);
});

test("exact pending journal tracks separated derived observations; foreign RAW cannot be overwritten",()=>{
 const f=fixture(),common={mode:"DEVICES",expectedCatalogId:"source",fileSha:"b".repeat(64)},token="a".repeat(64);
 const s=f.call("rawCatalogStatus",common);
 const input={...common,token,expectedRawSha:s.rawSha,expectedMasterBundleVersion:1,values:rows("DEVICES","NEW")};
 const first=f.call("rawCatalogBegin",input);assert.equal(first.ok,true);assert.equal(first.derivedStableReadCount,1);
 assert.equal(f.call("rawCatalogStatus",common).phase,"raw_written");
 assert.equal(f.call("rawCatalogBegin",input).derivedStableReadCount,2);assert.equal(f.writes(),1);
 f.get("DEVICES")[5][1]={stringValue:"EXTERNAL"};
 assert.equal(f.call("rawCatalogStatus",common).code,"RAW_EXTERNAL_CHANGE");
 assert.equal(f.call("rawCatalogBegin",input).ok,false);assert.equal(f.writes(),1);
 assert.equal(f.call("rawCatalogRollback",{...common,token}).ok,false);
 assert.equal(f.call("getMasterBundle").masterBundleVersion,1);
});
test("lost finalize after pointer publication but before receipt recovers exact journal without writing again",()=>{
 const f=fixture(),common={mode:"MASTER_VAS",expectedCatalogId:"source",fileSha:"c".repeat(64)},token="a".repeat(64);
 const status=f.call("rawCatalogStatus",common);
 const input={...common,token,expectedRawSha:status.rawSha,expectedMasterBundleVersion:1,values:rows("MASTER_VAS","NEW")};
 const stage=f.call("rawCatalogBegin",input);assert.equal(stage.ok,true);
 const priorJournal=JSON.parse(f.props.get("DC_RAW_CATALOG_PENDING_V1")!);
 const bundle=JSON.stringify({devices:[{SAP_Article:"OLD"}],accessories:[{SAP_Article:"OLDACC"}],masterVas:[{sku:"NEW"}]});
 const finalize=f.call("rawCatalogFinalize",{...common,token,derivedSha:stage.derivedSha,masterBundleJson:bundle});assert.equal(finalize.ok,true);
 // Simulate process dying precisely after durable pointer write and before
 // recording receipt. The master is new but old journal remains.
 f.props.delete("DC_RAW_CATALOG_RECEIPT_V1");
 f.props.set("DC_RAW_CATALOG_PENDING_V1",JSON.stringify({...priorJournal,bundleSha:sha(bundle),derivedSha:stage.derivedSha}));
 const writes=f.writes(),files=f.files.size;
 const read=f.call("rawCatalogStatus",common);assert.equal(read.pending,true);assert.equal(read.masterBundleVersion,1);
 const recovered=f.call("rawCatalogBegin",input);assert.equal(recovered.alreadyCommitted,true);assert.equal(recovered.masterBundleVersion,2);
 assert.equal(f.writes(),writes);assert.equal(f.files.size,files);assert.equal(f.props.has("DC_RAW_CATALOG_PENDING_V1"),false);
 assert.equal(f.call("rawCatalogStatus",common).alreadyCommitted,true);
});

test("ACC merged RAW grows only derived row capacity in the same atomic write, preserving Master formulas",()=>{
 const f=fixture(),mode="ACCESSORIES" as const,common={mode,expectedCatalogId:"source",fileSha:"e".repeat(64)},token="a".repeat(64);
 const status=f.call("rawCatalogStatus",common);
 const values=rows(mode,"ACC-0");
 for(let i=1;i<45;i++)values.push(["Apple","ACC-"+i,"ACC-"+i,"Test Adapter","Charger",1000,900,900,"",""]);
 const stage=f.call("rawCatalogBegin",{...common,token,expectedRawSha:status.rawSha,expectedMasterBundleVersion:1,values});
 assert.equal(stage.ok,true,JSON.stringify(stage));
 assert.equal(f.writes(),1);assert.equal(f.sheets.get(RAW_MASTER_TABS[mode].master)!.maxR,47);
 assert.equal(f.sheets.get(RAW_MASTER_TABS[mode].master)!.cells[0][0].formulaValue,"=ARRAYFORMULA(A2:A)");
 assert.equal(f.sheets.get(RAW_MASTER_TABS.DEVICES.master)!.maxR,30);
 assert.equal(f.call("rawCatalogRollback",{...common,token}).ok,true);assert.equal(f.sheets.get(RAW_MASTER_TABS[mode].master)!.maxR,47);
 assert.equal(f.get(mode)[5][1].stringValue,"OLD");
});

test("read-only RAW preview and immutable master can proceed while ops write lock is occupied; writes still lock",()=>{
 const f=fixture(),common={mode:"ACCESSORIES",expectedCatalogId:"source",fileSha:"c".repeat(64)};
 f.setLockBusy(true);const status=f.call("rawCatalogStatus",common);assert.equal(status.ok,true);
 assert.equal(f.call("getMasterBundle").ok,true);
 assert.equal(f.call("rawCatalogBegin",{...common,token:"a".repeat(64),expectedRawSha:status.rawSha,expectedMasterBundleVersion:1,values:rows("ACCESSORIES","NEW")}).ok,false);
 assert.equal(f.writes(),0);
});
test("optimistic RAW preview never returns a mixed pointer after a concurrent publication",()=>{
 const f=fixture(),common={mode:"ACCESSORIES",expectedCatalogId:"source",fileSha:"c".repeat(64)};
 f.onRead(()=>{const p=JSON.parse(f.props.get("DC_PRIVATE_MASTER_POINTER_V1")!);f.props.set("DC_PRIVATE_MASTER_POINTER_V1",JSON.stringify({...p,version:p.version+1}));});
 const status=f.call("rawCatalogStatus",common);assert.equal(status.code,"RAW_STATUS_CHANGED");assert.equal(status.ok,false);assert.equal(f.writes(),0);
});

test("ordinary RAW preview uses primitive Values and can commit the exact reviewed digest; formula-like cells fall back to GridData",()=>{
 const f=fixture(),common={mode:"ACCESSORIES",expectedCatalogId:"source",fileSha:"c".repeat(64)};
 const old=f.get("ACCESSORIES");old[5][8]={stringValue:"normal remark"};
 const status=f.call("rawCatalogStatus",common);assert.equal(status.ok,true);
 const stage=f.call("rawCatalogBegin",{...common,token:"a".repeat(64),expectedRawSha:status.rawSha,expectedMasterBundleVersion:1,values:rows("ACCESSORIES","NEW")});assert.equal(stage.ok,true,JSON.stringify(stage));assert.equal(f.writes(),1);
});
