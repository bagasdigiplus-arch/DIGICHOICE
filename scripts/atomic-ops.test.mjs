import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
const code=fs.readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8');
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(){
 const props=new Map([['SYNC_SECRET','qa-secret'],['DC_OPS_SPREADSHEET_ID','ops'],['DC_CATALOG_SPREADSHEET_ID','catalog']]);
 let data={Store_Meta:{id:1,rows:[['key','value','updatedAt'],['version',1,'old'],['masterRevision',1,'old'],['updatedAt','old','old']]},Active_Batches:{id:2,rows:[['batchId','batchNumber','staffName','status','version','updatedAt','createdAt','etpCompletedAt','itemsCount','payloadJson']]},SOH_Items:{id:3,rows:[['normalizedSku','sku','productName','itemType','category','lob','brand','onHandQty','unitPrice','updatedAt','extraJson'],['QA','QA','Device','Device','Device','iPhone','Apple',1,100,'old','']]},Active_Promos:{id:4,rows:[['promoId','code','title','scope','promoType','isActive','discountType','discountValue','minTransaction','periodLabel','updatedAt','payloadJson']]}};
 let failAt=-1, lostResponse=false, privateFile=true, calls=0, directWrites=0, locked=false, requestCount=0;
 const user={getEmail:()=> 'private@example.test'};
 const wb={getId:()=> 'ops',getSheets:()=>Object.keys(data).map(name=>sheet(name)),getSheetByName:name=>data[name]?sheet(name):null};
 function sheet(name){const src=data[name];return {getSheetId:()=>src.id,getMaxRows:()=>1000,getMaxColumns:()=>12,getLastRow:()=>src.rows.length,getLastColumn:()=>Math.max(0,...src.rows.map(r=>r.length)),getRange:(r,c,n,m)=>({getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>src.rows[r+i-1]?.[c+j-1]??'')),setValues:()=>{directWrites++;throw Error('Unexpected direct write');}})};}
 const ctx=vm.createContext({Date,JSON,Number,String,Array,Math,Error,isFinite,Utilities:{DigestAlgorithm:{SHA_256:true},Charset:{UTF_8:true},computeDigest:(_,raw)=>Array.from(crypto.createHash('sha256').update(raw).digest())},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null})},DriveApp:{Access:{PRIVATE:'private'},getFileById:()=>({getOwner:()=>user,getEditors:()=>[],getViewers:()=>[],getSharingAccess:()=>privateFile?'private':'anyone'})},SpreadsheetApp:{openById:id=>{if(id!=='ops')throw Error('Wrong workbook');return wb;}},LockService:{getScriptLock:()=>({waitLock:()=>{assert.equal(locked,false);locked=true;},releaseLock:()=>{assert.equal(locked,true);locked=false;}})},ContentService:{MimeType:{JSON:'json'},createTextOutput:raw=>({setMimeType:()=>raw})},Sheets:{Spreadsheets:{batchUpdate:(body,id)=>{
  assert.equal(id,'ops'); assert(locked); calls++;requestCount=body.requests.length;
  const staging=copy(data);
  body.requests.forEach((req,index)=>{
   if(index===failAt)throw Error('Simulated failure before atomic commit');
   if(req.addSheet){const p=req.addSheet.properties;staging[p.title]={id:p.sheetId,rows:[]};}
   if(req.updateCells){const {start,rows}=req.updateCells;const target=Object.values(staging).find(s=>s.id===start.sheetId);assert(target);rows.forEach((row,i)=>{const ri=start.rowIndex+i;while(target.rows.length<=ri)target.rows.push([]);row.values.forEach((cell,j)=>{const c=start.columnIndex+j,v=cell.userEnteredValue;target.rows[ri][c]=v?(v.stringValue??v.numberValue??v.boolValue??''):'';});});}
  });
  data=staging;
  if(lostResponse)throw Error('Simulated response lost after whole atomic commit');
 }}}});
 vm.runInContext(code,ctx);
 const call=(action,body={})=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({action,secret:'qa-secret',...body})}}));
 function patch(){return call('patchOpsState',{expectedVersion:1,masterRevision:1,upsertBatches:[['B1',1,'QA','finished_etp',1,'new','new','',1,'{}']],sohDeltas:[{normalizedSku:'QA',absoluteQty:0}],metaRows:[['nextBatchNumber',2,'new']],upsertPromos:[['P1','P','test','all','x',true,'fixed',1,0,'','','{}']]});}
 return {ctx,props,call,patch,snapshot:()=>copy(data),setFail:i=>{failAt=i},setLost:()=>{lostResponse=true},setPublic:()=>{privateFile=false},counts:()=>({calls,directWrites,requestCount}),isLocked:()=>locked};
}
test('all four operational tabs and version update in one batch',()=>{const f=fixture();assert.equal(f.patch().ok,true);const d=f.snapshot();assert.equal(d.SOH_Items.rows[1][7],0);assert.equal(d.Active_Batches.rows[1][0],'B1');assert.equal(d.Active_Promos.rows[1][0],'P1');assert.equal(f.call('getOpsMeta').version,2);assert.equal(f.counts().calls,1);assert.equal(f.counts().directWrites,0);assert(!f.isLocked());});
test('failure at every planned operation leaves the full prior workbook unchanged and releases lock',()=>{const baseline=fixture();baseline.patch();const n=baseline.counts().requestCount;assert(n>=4);for(let i=0;i<n;i++){const f=fixture(),before=f.snapshot();f.setFail(i);assert.equal(f.patch().ok,false);assert.deepEqual(f.snapshot(),before);assert(!f.isLocked());assert.equal(f.counts().directWrites,0);f.setFail(-1);assert.equal(f.patch().ok,true);assert.equal(f.call('getOpsMeta').version,2);}});
test('lost response after commit rejects stale retry without double deduction',()=>{const f=fixture();f.setLost();assert.equal(f.patch().ok,false);const committed=f.snapshot();assert.equal(f.call('getOpsMeta').version,2);assert.equal(f.patch().code,'VERSION_CONFLICT');assert.deepEqual(f.snapshot(),committed);assert.equal(f.snapshot().SOH_Items.rows[1][7],0);assert.equal(f.counts().calls,1);});
test('private target, configured distinct from catalog, is mandatory',()=>{for(const mutate of [f=>f.setPublic(),f=>f.props.delete('DC_OPS_SPREADSHEET_ID'),f=>f.props.set('DC_OPS_SPREADSHEET_ID','catalog')]){const f=fixture();const before=f.snapshot();mutate(f);assert.equal(f.patch().ok,false);assert.equal(f.counts().calls,0);assert.deepEqual(f.snapshot(),before);}});
test('legacy writes and migration cannot overwrite active split state',()=>{const f=fixture();const before=f.snapshot();assert.equal(f.call('setOpsState',{expectedVersion:1,state:{version:1}}).code,'LEGACY_WRITE_DISABLED');assert.equal(f.ctx.migrateLegacyStateToSplitTabs().ok,false);assert.deepEqual(f.snapshot(),before);assert.equal(f.counts().calls,0);});
test('unknown or stale version never writes',()=>{const f=fixture();assert.equal(f.call('patchOpsState').code,'INVALID_VERSION');assert.equal(f.call('patchOpsState',{expectedVersion:0}).code,'VERSION_CONFLICT');assert.equal(f.counts().calls,0);});

test('public GET is status only and every POST action requires configured secret',()=>{
 const f=fixture();f.props.delete('DC_CATALOG_SPREADSHEET_ID');f.props.delete('DC_OPS_SPREADSHEET_ID');
 const health=JSON.parse(f.ctx.doGet());assert.deepEqual(Object.keys(health).sort(),['ok','service','version']);assert.equal(health.ok,true);
 for(const action of ['getMasterBundle','getOpsMeta','getOpsState','patchOpsState','setMasterBundle','readPriceList','getPriceList']) {
  for(const secret of [undefined,'wrong','']) {assert.equal(f.call(action,{secret}).code,'UNAUTHORIZED');}
 }
 f.props.delete('SYNC_SECRET');assert.equal(f.call('getMasterBundle').code,'UNAUTHORIZED');assert.equal(f.counts().calls,0);
});
