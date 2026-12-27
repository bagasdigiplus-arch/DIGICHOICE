import test from "node:test";
import assert from "node:assert/strict";
import {buildQuickPosBatch} from "./quickPos";
import {QA_DEVICES,QA_ACCESSORIES,QA_QOALA} from "./qaDemo";
import {reconcileSohWithBatchTransitions,INITIAL_DAILY_OPS} from "./storeOperations";
import type {SharedStoreOpsPayload,CartItem} from "@/types/ascg";
const d=QA_DEVICES[0], item:CartItem={id:d.Device_ID,sku:d.SAP_Article,name:d.Model_Varian,category:"Device",brand:"Apple",price:d.Harga_SRP_Promo,qty:1};
const day="2026-12-25",now=day+"T10:00:00Z";
const base:SharedStoreOpsPayload={version:2,batches:[],nextBatchNumber:1,dailyOps:INITIAL_DAILY_OPS,activityHistory:[],sohItems:[{sku:d.SAP_Article,productName:d.Model_Varian,category:"iPhone",brand:"Apple",itemType:"Device",onHandQty:2}],sohDeductionLogs:[],activePromos:[],staffPresets:["QA SALES"],masterRevision:3,updatedAt:now};
const master={devices:QA_DEVICES,accessories:QA_ACCESSORIES,qoalaTiers:QA_QOALA,sharedMasterVersion:3};
const payload={requestId:"FAST-12345678-1234-4234-8234-123456789012",operationalDate:day,staffName:"QA SALES",memberMapPhone:"",items:[item],send:true};
const build=(state=base,override={},m:Record<string,unknown>|null=master)=>buildQuickPosBatch({state,payload:{...payload,...override},master:m,today:day,now});
test("POS cart uses canonical prices and monotonic number, creates one queued batch",()=>{const x=build({...base,nextBatchNumber:8});assert.ok("batch"in x);assert.equal(x.batch.batchNumber,8);assert.equal(x.batch.status,"finished_etp");assert.equal(x.batch.paymentConfig?.paymentMethod,"FULL");assert.equal(x.batch.items[0].price,item.price);const stock=reconcileSohWithBatchTransitions({prevBatches:[],nextBatches:[x.batch],sohItems:base.sohItems,sohDeductionLogs:[]});assert.equal(stock.sohItems[0].onHandQty,1);});
test("same request replays existing transaction without master or duplicate",()=>{const x=build();assert.ok("batch"in x);const y=build({...base,batches:[x.batch],nextBatchNumber:2},{},null);assert.ok("batch"in y);assert.equal(y.existing,true);const altered=build({...base,batches:[x.batch]},{items:[{...item,qty:2}]});assert.ok("error"in altered);});
test("rejects stale master, changed price, wrong staff, bad quantity, prior day",()=>{assert.ok("error"in build(base,{},null));assert.ok("error"in build(base,{}, {...master,sharedMasterVersion:0}));assert.ok("error"in build(base,{items:[{...item,price:1}]}));assert.ok("error"in build(base,{staffName:"Unknown"}));assert.ok("error"in build(base,{items:[{...item,qty:-1}]}));assert.ok("error"in build(base,{operationalDate:"2026-12-24"}));});
test("rejects duplicated SKU rows and mismatched protection",()=>{assert.ok("error"in build(base,{items:[item,item]}));const q=QA_QOALA[0];const protect:CartItem={id:q.Tier_ID,sku:q.SKU_24_Bln,name:q.Nama_Paket,category:"Qoala",brand:"Qoala",price:q.Premi_24_Bln,qty:1};assert.ok("error"in build(base,{items:[protect]}));assert.ok("batch"in build(base,{items:[item,protect]}));});

test("POS payment simulation is retained at cashier and replay does not overwrite it",()=>{
 const paymentConfig={paymentMethod:"CC_0",tenor:6,voucherAmount:500000,mapclubPoints:100000,splitDpCash:1000000,tradeInManualPrice:2000000};
 const built=build(base,{paymentConfig});
 assert.ok("batch" in built);
 assert.equal(built.batch.paymentConfig?.paymentMethod,"CC_0");
 assert.equal(built.batch.paymentConfig?.tenor,6);
 assert.equal(built.batch.paymentConfig?.voucherAmount,500000);
 assert.equal(built.batch.paymentConfig?.splitDpCash,1000000);
 const state={...base,batches:[built.batch]};
 const replay=build(state,{paymentConfig},null);assert.ok("batch"in replay);assert.equal(replay.existing,true);
 assert.ok("error"in build(state,{paymentConfig:{...paymentConfig,tenor:12}},null));
 assert.equal(built.batch.items[0].price,item.price);
});
test("POS payment rejects invalid fields and stale programs instead of silently changing estimate",()=>{
 for (const paymentConfig of [{paymentMethod:"UNKNOWN"},{paymentMethod:"CC_0",tenor:5},{voucherAmount:-1},{splitDpCash:"500"},{selectedBankId:"DELETED"},{selectedTradeInId:"DELETED"},{paymentMethod:"BNPL",selectedBnplProgramId:"MISSING"}]) {
   assert.ok("error"in build(base,{paymentConfig}));
 }
});
test("POS preserves a valid BNPL program for cashier without repricing the SKU",()=>{
 const provider={BNPL_ID:"P-6",Nama_Provider:"QA Provider",Tenor_Tersedia:[6],Bunga_Bulanan_Pct:1,Biaya_Admin:25000,Min_DP_Pct:0};
 const m={...master,bnplProviders:[provider]};
 const result=build(base,{paymentConfig:{paymentMethod:"BNPL",tenor:6,selectedBnplId:"P-6",selectedBnplProgramId:"P-6"}},m);
 assert.ok("batch"in result);assert.equal(result.batch.paymentConfig?.selectedBnplProgramId,"P-6");assert.equal(result.batch.items[0].price,item.price);
});
