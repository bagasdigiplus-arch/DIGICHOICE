// EDITOR-ONLY synthetic QA harness; never deploy this file on production.
// Use in the dedicated DIGICHOICE QA Apps Script, with Sheets v4 enabled.
// Leaves the prior synthetic data and all production files untouched.
function qaRunRevisi17Atomic() {
  var props=PropertiesService.getScriptProperties();
  var secret=props.getProperty("SYNC_SECRET");
  if(!secret)throw new Error("QA secret must already exist.");
  var ops=SpreadsheetApp.create("DIGICHOICE Revisi 17 — QA operations " + new Date().toISOString());
  var catalog=SpreadsheetApp.create("DIGICHOICE Revisi 17 — QA catalog " + new Date().toISOString());
  var stage=SpreadsheetApp.create("DIGICHOICE Revisi 17 — QA migration stage " + new Date().toISOString());
  if(![ops,catalog,stage].every(function(s){return isPrivateMasterFile_(DriveApp.getFileById(s.getId()));}))throw new Error("QA files not private.");
  props.setProperties({DC_OPS_SPREADSHEET_ID:ops.getId(),DC_CATALOG_SPREADSHEET_ID:catalog.getId(),DC_MIGRATION_SOURCE_ID:ops.getId(),DC_MIGRATION_STAGE_ID:stage.getId()});
  ops.getSheets()[0].setName(STAFF_DIRECTORY_TAB).getRange(1,1,3,4).setValues([["Salesperson No.","Salesperson Name","Status","Role"],["99999901","QA SALES","Active","STAFF"],["99999902","QA KASIR","Active","SPV"]]);
  catalog.getSheets()[0].getRange(1,1,2,2).setValues([["SKU","Price"],["QA-DEVICE",1000000]]);
  SpreadsheetApp.flush();
  function call(action,payload){var req=Object.assign({action:action,secret:secret},payload||{});return JSON.parse(doPost({postData:{contents:JSON.stringify(req)}}).getContent());}
  function require_(check,label){if(!check)throw new Error("FAIL "+label);Logger.log("PASS "+label);}
  var seed=call("patchOpsState",{expectedVersion:0,masterRevision:1,replaceBatches:true,batchRows:[],replaceSoh:true,sohRows:[["QADEVICE","QA-DEVICE","QA Device","Device","iPhone","iPhone","Apple",1,1000000,"old",""]],replacePromos:true,promoRows:[],metaRows:[["masterRevision",1,"old"],["nextBatchNumber",1,"old"]]});
  require_(seed.ok&&seed.version===1,"initial atomic split storage");
  Logger.log("QA17 PHASE 1 PASS — run qaRunRevisi17RejectAndCommit next.");
}
function qaRunRevisi17RejectAndCommit() {
  var props=PropertiesService.getScriptProperties(),secret=props.getProperty("SYNC_SECRET");
  var ops=configuredOpsSpreadsheet_();
  function call(action,payload){var req=Object.assign({action:action,secret:secret},payload||{});return JSON.parse(doPost({postData:{contents:JSON.stringify(req)}}).getContent());}
  function require_(check,label){if(!check)throw new Error("FAIL "+label);Logger.log("PASS "+label);}
  var oldState=call("getOpsState");require_(oldState.ok&&oldState.version===1&&oldState.tables,"fresh invocation read after seed");
  var oldHash=masterHash_(JSON.stringify(oldState.tables));
  var tabs=ops.getSheetByName(TAB_SOH);
  var sid=tabs.getSheetId(), rejected=false;
  try {Sheets.Spreadsheets.batchUpdate({requests:[
    {updateCells:{start:{sheetId:sid,rowIndex:1,columnIndex:7},rows:[{values:[{userEnteredValue:{numberValue:0}}]}],fields:"userEnteredValue"}},
    {updateCells:{start:{sheetId:2147483647,rowIndex:0,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:"must not commit"}}]}],fields:"userEnteredValue"}}
  ]},ops.getId());}catch(err){rejected=true;}
  require_(rejected,"real Sheets service rejected invalid second write");
  require_(masterHash_(JSON.stringify(call("getOpsState").tables))===oldHash,"no partial writes across failed atomic batch");
  var patch={expectedVersion:1,masterRevision:1,upsertBatches:[["QA-BATCH-1",1,"QA SALES","etp_completed",1,"new","new","new",1,"{}"]],sohDeltas:[{normalizedSku:"QADEVICE",absoluteQty:0}],upsertPromos:[["QA-PROMO","Q","QA","all","fixed",true,"fixed",1,0,"","new","{}"]],metaRows:[["nextBatchNumber",2,"new"]]};
  var result=call("patchOpsState",patch);
  require_(result.ok&&result.version===2,"batch committed successfully");
  Logger.log("QA17 PHASE 2 PASS — run qaRunRevisi17Verify next.");
}
function qaRunRevisi17Verify(){
  var props=PropertiesService.getScriptProperties(),secret=props.getProperty("SYNC_SECRET");
  function call(action,payload){var req=Object.assign({action:action,secret:secret},payload||{});return JSON.parse(doPost({postData:{contents:JSON.stringify(req)}}).getContent());}
  function require_(check,label){if(!check)throw new Error("FAIL "+label);Logger.log("PASS "+label);}
  var after=call("getOpsState");
  require_(after.ok&&after.version===2&&after.tables.activeBatches[0][0]==="QA-BATCH-1"&&after.tables.sohItems[0][7]===0&&after.tables.activePromos[0][0]==="QA-PROMO","batch, stock, promo and version committed together");
  var stale={expectedVersion:1,masterRevision:1,sohDeltas:[{normalizedSku:"QADEVICE",absoluteQty:0}]};
  require_(call("patchOpsState",stale).code==="VERSION_CONFLICT"&&call("getOpsState").tables.sohItems[0][7]===0,"stale retry cannot double-deduct stock");
  var roster=call("getStaffDirectory"),data=call("getCatalogRows",{key:"MASTER_DEVICES"});
  require_(roster.ok&&roster.rows.length===3,"private roster read");
  require_(data.ok&&data.rows[1][0]==="QA-DEVICE","private catalog read");
  require_(call("getCatalogRows",{key:"STAFF_SALES"}).code==="FORBIDDEN_TAB","catalog cannot expose private roster");
  require_(call("getOpsState",{secret:"invalid-test-only"}).code==="UNAUTHORIZED","backend denies wrong secret");
  var migrated=stagePrivateOperationalMigration();
  require_(migrated.ok&&migrated.activeVersion===2&&!migrated.activated,"migration exact checksum without activation");
  require_(stagePrivateOperationalMigration().unchanged===true,"migration identical retry does not overwrite");
  Logger.log("QA17 ALL PASS — private synthetic Sheets only; no deployment.");
}
