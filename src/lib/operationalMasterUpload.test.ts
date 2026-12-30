import test from "node:test";
import assert from "node:assert/strict";
import {mergeOperationalMasterUpload} from "./operationalMasterUpload";
test("operational patch changes designated dataset only, never publishes a stale catalog",()=>{
 const prior={devices:[{sku:"A",price:100}],accessories:[{sku:"B",price:20}],bankPromos:[{Bank_ID:"B1"}],bnplProviders:[{BNPL_ID:"N1"}],tradeInDevices:[{sku:"T1"}],catalogQuarantine:{v:1}};
 const patch={bankPromos:[{Bank_ID:"B2"}]};
 const next=mergeOperationalMasterUpload(prior,patch);
 assert.deepEqual(next,{...prior,...patch});assert.equal(next.devices,prior.devices);assert.equal(next.catalogQuarantine,prior.catalogQuarantine);
 for(const bad of [{},null,{devices:[]},{accessories:[{sku:"X"}]},{bankPromos:[]},{tradeInDevices:[]},{bankPromos:"invalid"},{ccBnplTable:{headers:[],rows:[]}}])assert.throws(()=>mergeOperationalMasterUpload(prior,bad));
});
