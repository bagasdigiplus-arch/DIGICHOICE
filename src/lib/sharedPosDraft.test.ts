import test from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_POS_PAYMENT} from "./posPayment";
import {formatPosBatchNumber,makeLocalPosDraft,nextPreviewBatchNumber,selectedPosHold,shouldDefaultToPosForAuthSession} from "./sharedPosDraft";

test("first login defaults to POS on any screen; selected mode remains in the same session",()=>{
 assert.equal(shouldDefaultToPosForAuthSession(null,"staff:1",null),true);
 assert.equal(shouldDefaultToPosForAuthSession("staff:1","staff:1","classic"),false);
 assert.equal(shouldDefaultToPosForAuthSession("staff:1","staff:2","classic"),true);
 assert.equal(shouldDefaultToPosForAuthSession("staff:1","staff:1","pos"),true);
});
test("number and local cart metadata survive a view change; only an actual server Hold can be selected",()=>{
 const items=[{id:"test",sku:"A",name:"Product",category:"Accessory" as const,price:1000,qty:2}];
 const payment={...DEFAULT_POS_PAYMENT,paymentMethod:"FULL" as const};
 const batch=makeLocalPosDraft(6,items,"Sales","",payment);
 assert.equal(batch.status,"Hold");assert.deepEqual(batch.items,items);assert.equal(batch.batchNumber,6);assert.notEqual(batch.paymentConfig,payment);
 assert.equal(formatPosBatchNumber(6),"Batch #006");
 assert.equal(formatPosBatchNumber(6,true),"Batch sementara #006");
 assert.equal(formatPosBatchNumber(null,true),"Batch sementara #—");
 assert.equal(nextPreviewBatchNumber({nextBatchNumber:5,batches:[batch]}),7);
 assert.equal(selectedPosHold([batch],batch.id,true),null);
 assert.equal(selectedPosHold([{...batch,status:"finished_etp"}],batch.id,false),null);
 assert.equal(selectedPosHold([batch],batch.id,false),batch);
 assert.equal(items[0].qty,2);
});
