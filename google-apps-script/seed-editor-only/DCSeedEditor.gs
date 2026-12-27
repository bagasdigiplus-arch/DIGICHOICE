// EDITOR ONLY. Requires compiled DCSeedParser.gs from exact Revisi17 source.
// Never add functions to doPost or expose a public endpoint. Preview prints aggregate metadata only.
function dcSeedReadPinnedCatalog_() {
  var props=PropertiesService.getScriptProperties();
  var ops=String(props.getProperty('DC_OPS_SPREADSHEET_ID')||'').trim();
  var catalog=String(props.getProperty('DC_CATALOG_SPREADSHEET_ID')||'').trim();
  if(!ops||!catalog||ops===catalog||ops!==String(props.getProperty('DC_SEED_EXPECTED_OPS_ID')||'').trim()||catalog!==String(props.getProperty('DC_SEED_EXPECTED_CATALOG_ID')||'').trim())return {ok:false,code:'PIN_CONFIRMATION_REQUIRED'};
  // Both functions perform owner-private sharing checks before any catalog read.
  configuredOpsSpreadsheet_();configuredCatalogSpreadsheet_();
  if(masterPointer_())return {ok:false,code:'MASTER_ALREADY_EXISTS'};
  var keys=DCSeedParser.requiredKeys, rows={};
  for(var i=0;i<keys.length;i++){var result;if(keys[i]==="PRICELIST_VAS"){var book=configuredCatalogSpreadsheet_(),sheet=book.getSheetByName("PRICELIST VAS");result=sheet&&sheet.getSheetId()===1480781695?{ok:true,rows:sheet.getDataRange().getDisplayValues()}:{ok:false};}else result=getCatalogRows_(keys[i]);if(!result.ok||!Array.isArray(result.rows))return{ok:false,code:'CATALOG_TAB_UNAVAILABLE',counts:{read:i,total:keys.length}};rows[keys[i]]=result.rows;}
  var sourceSha=masterHash_(JSON.stringify(rows));

  return {ok:true,rows:rows,sourceSha:sourceSha};
}
function dcSeedCatalogInspect_() {
  var loaded=dcSeedReadPinnedCatalog_();if(!loaded.ok)return loaded;
  var props=PropertiesService.getScriptProperties(),rows=loaded.rows,sourceSha=loaded.sourceSha;
  var mode=String(props.getProperty('DC_SEED_QUARANTINE_ENABLED')||'').trim(),parsed;
  if(mode&&mode!=='0'&&mode!=='1')return{ok:false,code:'QUARANTINE_MODE_INVALID'};
  if(mode==='1'){
    var count=Number(props.getProperty('DC_SEED_QUARANTINE_MANIFEST_PARTS')),parts=[];
    if(!Number.isInteger(count)||count<1||count>32)return{ok:false,code:'QUARANTINE_MANIFEST_PARTS_INVALID'};
    for(var part=1;part<=count;part++){
      var piece=props.getProperty('DC_SEED_QUARANTINE_MANIFEST_'+part);
      if(!piece||Utilities.newBlob(piece,'text/plain').getBytes().length>8000)return{ok:false,code:'QUARANTINE_MANIFEST_PARTS_INVALID'};
      parts.push(piece);
    }
    var manifest;try{manifest=JSON.parse(parts.join(''));}catch(err){return{ok:false,code:'QUARANTINE_MANIFEST_INVALID'};}
    parsed=DCSeedParser.prepareQuarantinedSeed(rows,manifest,sourceSha,masterHash_);
  }else parsed=DCSeedParser.prepareSeed(rows);
  if(!parsed.ok){var rejected={ok:false,code:'CATALOG_VALIDATION_FAILED',issues:parsed.issues,counts:parsed.counts,sourceSha:sourceSha};if(parsed.quarantineSummary)rejected.quarantineSummary=parsed.quarantineSummary;return rejected;}

  var raw=JSON.stringify(parsed.bundle),sha=masterHash_(raw);
  // Private Drive retains the exact JSON; browser requests use lossless column encoding.
  var rawBytes=Utilities.newBlob(raw,"application/json").getBytes().length,wireBytes=Utilities.newBlob(JSON.stringify(dcSeedMasterWire_(parsed.bundle)),"application/json").getBytes().length;
  if(raw.length>6000000||wireBytes>3900000)return{ok:false,code:"BUNDLE_TOO_LARGE",counts:parsed.counts,sourceSha:sourceSha,rawBytes:rawBytes,wireBytes:wireBytes};
  var ready={ok:true,counts:parsed.counts,sourceSha:sourceSha,bundleSha:sha,raw:raw,version:0,rawBytes:rawBytes,wireBytes:wireBytes};if(parsed.quarantineSummary)ready.quarantineSummary=parsed.quarantineSummary;return ready;
}
function dcSeedCatalogPreview() {
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{var p=dcSeedCatalogInspect_();delete p.raw;Logger.log(JSON.stringify(p));return p;}
  catch(err){var result={ok:false,code:'PRIVATE_CATALOG_READ_FAILED'};Logger.log(JSON.stringify(result));return result;}
  finally{lock.releaseLock();}
}
function dcSeedCatalogCommit() {
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var props=PropertiesService.getScriptProperties(),p=dcSeedCatalogInspect_();
    if(!p.ok){delete p.raw;Logger.log(JSON.stringify(p));return p;}
    if(p.sourceSha!==props.getProperty('DC_SEED_EXPECTED_SOURCE_SHA')||p.bundleSha!==props.getProperty('DC_SEED_EXPECTED_BUNDLE_SHA')||(p.quarantineSummary&&p.quarantineSummary.manifestSha256!==props.getProperty('DC_SEED_EXPECTED_QUARANTINE_MANIFEST_SHA')))return {ok:false,code:'EXPLICIT_REVIEW_HASH_REQUIRED'};
    // New independent read. No pointer update unless every source row and output are identical again.
    var latest=dcSeedCatalogInspect_();if(!latest.ok||latest.sourceSha!==p.sourceSha||latest.bundleSha!==p.bundleSha||masterPointer_())return {ok:false,code:'SOURCE_OR_MASTER_CHANGED'};
    // The existing private Drive publisher stages a new private artifact, reads it back, then CAS-publishes the pointer.
    // Does NOT call patchOpsState, NOTIFY_MASTER_UPDATE, UPLOAD_PROMO, or update operational/version tables.
    var saved=publishPrivateMaster_({expectedMasterBundleVersion:0,masterBundleJson:latest.raw});
    var checked=getPrivateMasterResponse_();if(!saved.ok||!checked.ok||checked.masterBundleVersion!==1||checked.masterBundleSha!==latest.bundleSha)return {ok:false,code:'MASTER_COMMIT_NOT_VERIFIED'};
    var result={ok:true,masterBundleVersion:1,counts:latest.counts,sourceSha:latest.sourceSha,bundleSha:latest.bundleSha,opsMutated:false};if(latest.quarantineSummary)result.quarantineSummary=latest.quarantineSummary;Logger.log(JSON.stringify(result));return result;
  }catch(err){var failed={ok:false,code:'MASTER_COMMIT_NOT_VERIFIED'};Logger.log(JSON.stringify(failed));return failed;}
  finally{lock.releaseLock();}
}

// Same lossless JSON table shape as src/lib/masterWire.ts, without browser APIs.
function dcSeedMasterWire_(bundle){
  var fields={},tables={};
  function unsafe(k){return k==="__proto__"||k==="constructor"||k==="prototype";}
  Object.keys(bundle).forEach(function(k){
    if(unsafe(k))throw Error("Invalid master field");
    var v=bundle[k];
    if(Array.isArray(v)&&v.length&&v.every(function(r){return r&&typeof r==="object"&&!Array.isArray(r); })){
      var columns=[],ids=new Map(),rows=[];
      v.forEach(function(row){var keys=Object.keys(row).filter(function(key){return row[key]!==undefined;});if(keys.some(unsafe))throw Error("Invalid master column");var sig=JSON.stringify(keys),id=ids.get(sig);if(id===undefined){id=columns.length;ids.set(sig,id);columns.push(keys);}rows.push([id].concat(keys.map(function(key){return row[key];})));});
      tables[k]={columns:columns,rows:rows};
    } else fields[k]=v;
  });
  return {version:1,fields:fields,tables:tables};
}
