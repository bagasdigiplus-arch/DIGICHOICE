import {DEFAULT_QOALA_TIERS} from '../src/utils/csvParser';
export const fixture=()=>({
 PRICE_LIST_APPLE_DEVICE:[['Infinite Article','SAP Article','SAPDescription','Category','','Normal Price','Promotion Price'],['','QA-DEVICE','iPhone QA 256GB','iPhone','QADEVICE','25000000','20000000']],
 PRICE_LIST_ACCESSORIES:[['Brand','SAP Article','Article Mapemall','SAP Description','Category','Reference SRP','Current SRP Cash','Repricing Cash'],['QA','QA-ACC','QAACC','QA Case','Case','500000','450000','400000']],
 MASTER_DEVICES:[['SKU / Article Code','Clean SKU / MPN','S/N / UPC','Kategori / LOB','Nama Produk Lengkap','Model Series','Kapasitas / Ukuran','Warna / Finish','Harga Normal (SRP)','Harga Jual Aktif'],['QA-DEVICE','QADEVICE','','iPhone','iPhone QA 256GB','QA','256GB','Black','25000000','20000000']],
 MASTER_ACCESSORIES:[['SKU / Article Code','S/N','Brand / Merek','Kategori Aksesoris','Nama Produk Lengkap','Kompatibilitas Device','Varian / Spesifikasi','Harga Normal (SRP)','Harga Jual Aktif'],['QA-ACC','','QA','Case','QA Case','iPhone QA','','500000','400000']],
 MASTER_VAS:[['SKU / Article Code','Article Mapemall','Provider / Brand','Kategori VAS','Nama Layanan VAS','Tipe Layanan','Durasi','Kompatibilitas Device','Harga Normal (SRP)','Harga Jual Aktif'],['QA-VAS','','QA','Provider','QA VAS','','','','100000','99000']],
 PROTEKSI_QOALA:DEFAULT_QOALA_TIERS.map(t=>[`${t.Min_Harga} - ${t.Kode_Tier==='KLAVVIP'?60000000:t.Max_Harga}`,t.Kode_Tier,String(t.Premi_12_Bln),String(t.Premi_18_Bln),String(t.Premi_24_Bln)]),
 PRICE_LIST_QOALA:DEFAULT_QOALA_TIERS.map(t=>[`${t.Min_Harga} - ${t.Kode_Tier==='KLAVVIP'?60000000:t.Max_Harga}`,t.Kode_Tier,String(t.Premi_12_Bln),String(t.Premi_18_Bln),String(t.Premi_24_Bln)]),
 PRICELIST_VAS:[["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash"],["QA","QA-VAS","QA-VAS","QA VAS","Others","100000","99000","99000"]],
 PROMO_CC_BNPL:[['Promo ID','Kategori Payment','Provider Partner','Tenor Bulan','Suku Bunga Pct','Biaya Layanan Admin','Min Transaksi','Promo','','Kode Voucher','Syarat Ketentuan'],['','','','','','','','Cashback','Free Cicilan'],['','Kartu Kredit','QA','12 Bulan','0.0%','0.0%','Rp10,000,000','Rp1,000,000','0','QA','Aktif'],['QA Promo','PayLater & Multifinance','QA BNPL','6 Bulan','2.6%','Rp0','Rp3,000,000','Rp500,000','2x','QA','Aktif']],
 TRADEIN_LAKU6:[['TradeIn ID','Brand Tipe Lama','Brand','Estimasi Harga Grade A','Estimasi Harga Grade B','Estimasi Harga Grade C'],['TI-QA-256','QA phone','QA','7800000','6825000','5725000']],
 LEGACY_APPLE_DEVICES:[['QA synthetic legacy']],PRODUK_FOKUS:[['Produk Best Seller'],['QA-DEVICE']],
});

/** Generated QA records only, no operational source. Existing verified SKUs remain. */
export function addQuarantineCases(x:ReturnType<typeof fixture>){
 x.PRICE_LIST_ACCESSORIES.push(['QA','QA-ACC-BLOCK','','QA conflict','Case','500000','450000','400000'],['QA','QA-ACC-BLOCK ','','QA conflict','Case','600000','450000','450000']);
 x.MASTER_ACCESSORIES.push(['QA-ACC-BLOCK','','QA','Case','QA conflict','','','500000','400000']);
 x.MASTER_VAS.push(['QA-OLD-VAS','','QA','Provider','QA old plan','','','','100000','90000']);
 x.PRICELIST_VAS.push(['QA','QA-NEW-VAS','','QA new plan','Others','100000','90000','90000\n80000']);
 x.MASTER_VAS.push(['QA-NEW-VAS','','QA','Provider','QA new plan','','','','100000','90000']);
 return x;
}
export const quarantineManifest=(sourceSha256:string)=>({version:1,sourceSha256,entries:[
 {catalog:'accessory',sku:'QA-ACC-BLOCK',reason:'SOURCE_CONFLICT',sourceRefs:['PRICE_LIST_ACCESSORIES!B3','PRICE_LIST_ACCESSORIES!B4','MASTER_ACCESSORIES!A3']},
 {catalog:'vas',sku:'QA-OLD-VAS',reason:'RETIRED',sourceRefs:['MASTER_VAS!A3']},
 {catalog:'vas',sku:'QA-NEW-VAS',reason:'CONDITIONAL_UNSUPPORTED',sourceRefs:['MASTER_VAS!A4','PRICELIST_VAS!B3']},
]});
