import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DataOperationsModal from "../components/DataOperationsModal";
import NewSidebarShell from "../components/NewSidebarShell";
import { readFileSync } from "node:fs";
const noop=()=>{};
const auth={nik:"99999901",name:"QA MT",role:"MT" as const,issuedAt:"2026-12-29T10:00:00Z",expiresAt:"2026-12-29T16:59:59Z",operationalDate:"2026-12-29"};
const hub=(canUpload:boolean,isSyncing=false)=>renderToStaticMarkup(React.createElement(DataOperationsModal,{canUpload,isSyncing,lastSyncAt:"",lastSyncMode:null,statuses:[],onClose:noop,onUpload:noop,onSync:noop}));
test("hub exposes exactly one quick, full and role-authorized upload action",()=>{
 const m=hub(true);assert.equal((m.match(/data-testid="sync-quick-btn"/g)||[]).length,1);assert.equal((m.match(/data-testid="sync-full-btn"/g)||[]).length,1);assert.equal((m.match(/data-testid="data-hub-upload"/g)||[]).length,1);
 assert.doesNotMatch(hub(false),/data-hub-upload/);
 assert.equal((hub(true,true).match(/disabled=""/g)||[]).length,3);
});
const sidebar=(customerMode:boolean)=>renderToStaticMarkup(React.createElement(NewSidebarShell,{activeTab:"CHECK_PRICE",onSelectTab:noop,accessoriesSubTab:"all",onSelectAccessoriesSubTab:noop,pricelistSubMenu:"SOH",onSelectPricelistSubMenu:noop,sohSubTab:"STOCK",onSelectSohSubTab:noop,masterPricelistTab:"DEVICES",onSelectMasterPricelistTab:noop,promoScope:"Device",onSelectPromoScope:noop,isSidebarCollapsed:false,onToggleSidebarCollapse:noop,isMobileDrawerOpen:false,onSetMobileDrawerOpen:noop,customerMode,onToggleCustomerMode:noop,darkMode:false,onToggleDarkMode:noop,authUser:auth,onLogout:noop,activeBatchItemCount:0,activeBatchNumber:1,readyEtpCount:0,isCartLocked:false,onOpenBatchDrawer:noop,isSyncingSheets:false,lastSyncAt:"",lastSyncMode:null,sheetSyncStatuses:[],onOpenDataHub:noop,children:null}));
test("staff sidebar one compact data hub, customer privacy and appearance control remain",()=>{
 const s=sidebar(false);assert.equal((s.match(/data-testid="sidebar-data-hub"/g)||[]).length,1);assert.doesNotMatch(s,/sidebar-sync-btn|sidebar-upload-btn/);assert.match(s,/sidebar-theme-toggle/);assert.match(s,/sidebar-customer-mode-toggle/);
 const c=sidebar(true);assert.doesNotMatch(c,/sidebar-data-hub/);assert.match(c,/sidebar-customer-mode-toggle/);assert.match(c,/sidebar-nav-promo/);
});
test("promo and master menus no longer render duplicated clear and sync buttons; upload retains SPV controls",()=>{
 const read=(n:string)=>readFileSync(new URL("../components/"+n+".tsx",import.meta.url),"utf8");
 assert.doesNotMatch(read("PromoBerjalanView"),/Clear Data Promo|onClearPromos/);
 assert.doesNotMatch(read("MasterPricelistView"),/onSyncSheets|title="Sync Cepat|title="Sync Penuh/);
 assert.match(read("DataUploadModal"),/Clear Data Promo/);assert.match(read("SharedUploadHub"),/Opsi Clear Data SOH \/ Promo \(SPV\)/);
});
