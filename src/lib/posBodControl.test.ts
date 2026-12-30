import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {PosBodControl,type BodFeedback} from "../components/PosBodControl";
import SohStockView from "../components/SohStockView";
const render=(locked:boolean,busy:boolean,feedback:BodFeedback|null)=>renderToStaticMarkup(React.createElement(PosBodControl,{locked,busy,feedback,onStart:()=>{}}));
test("POS BOD action provides immediate disabled loading and accessible feedback",()=>{
 assert.match(render(true,false,null),/Mulai Hari \(BOD\)/);
 const pending=render(true,true,null);
 assert.match(pending,/disabled=""/);assert.match(pending,/Memproses BOD/);assert.match(pending,/role="status"/);
 assert.match(pending,/Tidak perlu menekan tombol berulang/);
});
test("uncertain BOD response offers a status check and renders failure and success at the top of POS",()=>{
 const unknown={kind:"uncertain",text:"BOD belum terkonfirmasi"} as const;
 assert.match(render(true,false,unknown),/Cek status BOD/);assert.match(render(true,false,unknown),/role="alert"/);
 assert.match(render(true,true,unknown),/Mengecek status BOD/);
 const success=render(false,false,{kind:"success",text:"BOD berhasil tersimpan"});
 assert.doesNotMatch(success,/pos-start-bod/);assert.match(success,/BOD berhasil tersimpan/);
 assert.match(render(true,false,{kind:"error",text:"BOD ditolak"}),/BOD ditolak/);
 assert.equal(render(false,false,null),"");
 assert.equal(render(false,true,null),"");
 assert.equal(render(false,true,unknown),"");
});
test("SOH stock screen no longer includes any clear/hapus action, upload remains accessible",()=>{
 const markup=renderToStaticMarkup(React.createElement(SohStockView,{sohItems:[{sku:"QA-1",productName:"QA Device",itemType:"Device",category:"Device",onHandQty:1}],batches:[],sohDeductionLogs:[],onOpenUploadSoh:()=>{}}));
 assert.match(markup,/Upload Excel \/ CSV SOH/);
 assert.doesNotMatch(markup,/Clear Data SOH|Kosongkan SOH\?|Ya, Hapus/);
 assert.match(markup,/QA Device/);
});
