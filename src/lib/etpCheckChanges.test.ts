import {test} from "node:test";
import assert from "node:assert/strict";
import {applyEtpCheckChanges} from "./etpCheckChanges";
import type {CartBatch} from "@/types/ascg";
const batch:CartBatch={id:"B",batchNumber:1,staffName:"QA",memberMapPhone:"",status:"finished_etp",createdAt:"",updatedAt:"",version:4,items:["a","b","c"].map(id=>({id,sku:id,name:id,category:"Accessory",qty:1,price:100})),etpCheckedItemIds:["c"]};
test("rapid checklist update sets only changed bits, without mutating source or other keys",()=>{
 const result=applyEtpCheckChanges(batch,[{itemKey:"a",checked:true},{itemKey:"b",checked:true}])!;
 assert.deepEqual(result.batch.etpCheckedItemIds,["c","a","b"]);
 assert.deepEqual(batch.etpCheckedItemIds,["c"]);
 assert.equal(result.changed,true);
 const replay=applyEtpCheckChanges(result.batch,[{itemKey:"a",checked:true},{itemKey:"b",checked:true}])!;
 assert.equal(replay.changed,false);assert.equal(replay.batch,result.batch);
 const uncheck=applyEtpCheckChanges(result.batch,[{itemKey:"a",checked:false}])!;
 assert.deepEqual(uncheck.batch.etpCheckedItemIds,["c","b"]);
});
test("reject entire group for unknown/duplicate/non-boolean or completed batch",()=>{
 for(const invalid of [
  [{itemKey:"a",checked:true},{itemKey:"bad",checked:true}],
  [{itemKey:"a",checked:true},{itemKey:"a",checked:false}],
  [{itemKey:"a",checked:"true"}],[],null,
 ])assert.equal(applyEtpCheckChanges(batch,invalid),null);
 assert.equal(applyEtpCheckChanges({...batch,status:"etp_completed"},[{itemKey:"a",checked:true}]),null);
 assert.deepEqual(batch.etpCheckedItemIds,["c"]);
});
