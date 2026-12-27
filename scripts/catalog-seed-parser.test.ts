import test from 'node:test';import assert from 'node:assert/strict';import {prepareSeed} from './catalog-seed-parser';
import {fixture} from './catalog-seed-fixture';

test('strict synthetic catalog generates one fully reconciled bundle with actual SKU and prices; never imports operations',()=>{const p=prepareSeed(fixture());assert.equal(p.ok,true,JSON.stringify(p.issues));if(!p.ok||!p.bundle)throw Error('synthetic bundle not created');assert.equal(p.bundle.devices[0].Harga_SRP_Promo,20000000);assert.equal(p.bundle.accessories[0].Harga_Promo,400000);assert.equal(p.bundle.masterVas[0].hargaJualAktif,99000);assert.equal(p.bundle.qoalaTiers.length,8);assert.equal(p.bundle.qoalaTiers[7].Max_Harga,60000000);assert.equal(p.bundle.bankPromos.length,1);assert.equal(p.bundle.bnplProviders[0].Nama_Promo,'QA Promo');assert.equal(p.bundle.tradeInDevices[0].Harga_Grade_C,5725000);assert.equal(p.bundle.bnplProviders[0].Bunga_Bulanan_Pct,2.6);assert.equal((p.bundle as any).activePromos,undefined);assert.equal((p.bundle as any).staffDirectory,undefined);});
test('missing rows, conflicting duplicates, unknown curated SKU, mismatched price, malformed prices and missing Qoala fail closed',()=>{for(const mutate of [(x:ReturnType<typeof fixture>)=>x.PRICE_LIST_APPLE_DEVICE.push(['','QADEVICE','iPhone QA 256GB','iPhone','','25000000','21000000']),(x:ReturnType<typeof fixture>)=>x.MASTER_DEVICES[1][9]='19999999',(x:ReturnType<typeof fixture>)=>x.MASTER_ACCESSORIES.push(['UNKNOWN-SKU','','QA','Case','Unknown','','','500000','400000']),(x:ReturnType<typeof fixture>)=>x.PRICE_LIST_ACCESSORIES[1][7]='error 400000',(x:ReturnType<typeof fixture>)=>x.PROTEKSI_QOALA.pop(),(x:ReturnType<typeof fixture>)=>x.PROTEKSI_QOALA[0][3]='',(x:ReturnType<typeof fixture>)=>x.PROMO_CC_BNPL[3][3]='',(x:ReturnType<typeof fixture>)=>x.TRADEIN_LAKU6[1][5]='missing']){const x=fixture();mutate(x);const p=prepareSeed(x);assert.equal(p.ok,false,JSON.stringify(p.counts));assert.equal('bundle' in p,false);assert.ok(Object.keys(p.issues).length);}});

test('verified official spaced SKU, permanent upward repricing, VAS parentheses/plus and exact internal payment program IDs',()=>{const x=fixture();x.PRICE_LIST_ACCESSORIES[1][1]='QA ACC GY';x.PRICE_LIST_ACCESSORIES[1][7]='550000';x.PRICE_LIST_ACCESSORIES[1][9]='repricing 1 January synthetic s.d selamanya';x.MASTER_ACCESSORIES[1][0]='QA ACC GY';x.MASTER_ACCESSORIES[1][8]='550000';x.MASTER_VAS[1][0]='QA (12-3)+';x.PRICELIST_VAS[1][1]='QA (12-3)+';const p=prepareSeed(x);assert.equal(p.ok,true,JSON.stringify(p.issues));assert.equal(p.bundle?.accessories[0].Harga_Promo,550000);assert.equal(p.bundle?.accessories[0].Nominal_Diskon,0);assert.equal(p.bundle?.masterVas[0].sku,'QA (12-3)+');assert.match(p.bundle!.bankPromos[0].Bank_ID,/^CC-CAT-/);assert.match(p.bundle!.bnplProviders[0].BNPL_ID,/^BNPL-CAT-/);x.PRICE_LIST_ACCESSORIES[1][9]='unknown';assert.equal(prepareSeed(x).ok,false);});
test('actual-style official VAS duplicate, conditional multi-line repricing, cross-source Qoala discrepancy and curated-only SKU remain blocked',()=>{for(const mutate of [(x:ReturnType<typeof fixture>)=>x.PRICELIST_VAS.push(['QA','QA-VAS','QA-VAS','QA VAS','Others','200000','200000','200000']),(x:ReturnType<typeof fixture>)=>x.PRICELIST_VAS[1][7]='99000\n95000',(x:ReturnType<typeof fixture>)=>x.PRICE_LIST_QOALA[7][0]='50000001 - 61000000',(x:ReturnType<typeof fixture>)=>{x.MASTER_VAS[1][0]='KLABRONZE(12-3)';x.PRICELIST_VAS[1][1]='KLABRONZE(12-3)';},(x:ReturnType<typeof fixture>)=>x.MASTER_ACCESSORIES.push(['QA-UNKNOWN','','QA','Case','QA unknown','','','500000','400000'])]){const x=fixture();mutate(x);const p=prepareSeed(x);assert.equal(p.ok,false,JSON.stringify(p.counts));assert.equal('bundle' in p,false);}});

import crypto from 'node:crypto';
import {prepareQuarantinedSeed} from './catalog-seed-parser';
import {addQuarantineCases,quarantineManifest} from './catalog-seed-fixture';
const digest=(raw:string)=>crypto.createHash('sha256').update(raw).digest('hex');
test('optional manifest excludes only explicitly selected exact raw source rows, preserves originals, emits compact deterministic audit',()=>{
 const x=addQuarantineCases(fixture()),raw=JSON.stringify(x),sourceSha=digest(raw),m=quarantineManifest(sourceSha);
 assert.equal(prepareSeed(x).ok,false);
 const p=prepareQuarantinedSeed(x,m,sourceSha,digest);
 assert.equal(p.ok,true,JSON.stringify(p.issues));if(!p.ok||!('bundle' in p)||!p.bundle)throw Error('missing quarantine bundle');
 assert.equal(JSON.stringify(x),raw);assert.deepEqual(p.bundle.accessories.map(r=>r.SAP_Article),['QA-ACC']);assert.deepEqual(p.bundle.masterVas.map(r=>r.sku),['QA-VAS']);
 assert.deepEqual(p.bundle.catalogQuarantine.counts,{vas:2,accessory:1});assert.deepEqual(p.quarantineSummary.excludedSourceRows,{vas:3,accessory:3});
 assert(p.bundle.catalogQuarantine.entries.every(r=>!('sourceRefs' in r)));
 const reversed={...m,entries:[...m.entries].reverse().map(e=>({...e,sourceRefs:[...e.sourceRefs].reverse()}))};
 const p2=prepareQuarantinedSeed(x,reversed,sourceSha,digest);
 assert.equal(p2.ok,true);assert.equal(JSON.stringify(p),JSON.stringify(p2));
});
test('quarantine rejects stale hash, missing/extra refs, unknown SKU, aliases/cross-category collisions, duplicate manifest rows, and unrelated errors',()=>{
 const x=addQuarantineCases(fixture()),sha=digest(JSON.stringify(x)),m=quarantineManifest(sha);
 const bad=[{...m,sourceSha256:'f'.repeat(64)}, {...m,entries:m.entries.map((e,i)=>i?e:{...e,sourceRefs:e.sourceRefs.slice(1)})},
 {...m,entries:m.entries.map((e,i)=>i?e:{...e,sourceRefs:[...e.sourceRefs,'PRICE_LIST_ACCESSORIES!B2']})},
 {...m,entries:m.entries.map((e,i)=>i?e:{...e,sku:'QA-NOT-FOUND'})},
 {...m,entries:[...m.entries,m.entries[0]]},{...m,entries:m.entries.map((e,i)=>i?e:{...e,sku:'QA-DEVICE'})},
 {...m,entries:[]},{...m,extraneous:'unsafe'}];
 for(const manifest of bad){const p=prepareQuarantinedSeed(x,manifest,sha,digest);assert.equal(p.ok,false);assert.equal('bundle' in p,false);}
 x.PRICE_LIST_ACCESSORIES[3][1]='QA ACC BLOCK';let changed=digest(JSON.stringify(x));
 assert.equal(prepareQuarantinedSeed(x,quarantineManifest(changed),changed,digest).ok,false);
 x.PRICE_LIST_ACCESSORIES[3][1]='QA-ACC-BLOCK ';
 x.PRICE_LIST_APPLE_DEVICE[1][6]='not money';changed=digest(JSON.stringify(x));
 assert.equal(prepareQuarantinedSeed(x,quarantineManifest(changed),changed,digest).ok,false);
 assert.equal(prepareQuarantinedSeed(x,m,sha,digest).ok,false);
});
