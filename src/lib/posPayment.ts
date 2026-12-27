import type {BatchPaymentConfig, BankPromo, BnplProvider, TradeInDevice} from "@/types/ascg";
import {DEFAULT_BATCH_PAYMENT_CONFIG} from "./batchCart";
import {resolveBnplSelection} from "./bnplCascade";
import {resolveTradeInId} from "./tradeInCascade";

// Estimates use the existing Sales Workspace calculation; no SKU price or final payment
// amount is sent from the browser. The cashier still verifies actual benefits.
export const DEFAULT_POS_PAYMENT:BatchPaymentConfig={...DEFAULT_BATCH_PAYMENT_CONFIG,paymentMethod:"FULL"};
const moneyKeys=["tradeInManualPrice","manualBankDiscount","voucherAmount","mapclubPoints","splitDpCash"] as const;
const idKeys=["selectedTradeInId","selectedBankId","selectedBnplId","selectedBnplProgramId"] as const;
export function normalizePosPayment(input:unknown):{config:BatchPaymentConfig}|{error:string}{
 if(input===undefined)return {config:{...DEFAULT_POS_PAYMENT}};
 if(!input||typeof input!=="object"||Array.isArray(input))return {error:"Konfigurasi pembayaran tidak valid."};
 const raw=input as Record<string,unknown>;
 const config:BatchPaymentConfig={...DEFAULT_POS_PAYMENT};
 if(raw.paymentMethod!==undefined){
  if(raw.paymentMethod!=="FULL"&&raw.paymentMethod!=="CC_0"&&raw.paymentMethod!=="BNPL")return {error:"Metode pembayaran tidak valid."};
  config.paymentMethod=raw.paymentMethod;
 }
 if(raw.tradeInGrade!==undefined){
  if(raw.tradeInGrade!=="A"&&raw.tradeInGrade!=="B"&&raw.tradeInGrade!=="C")return {error:"Grade trade-in tidak valid."};
  config.tradeInGrade=raw.tradeInGrade;
 }
 if(raw.tenor!==undefined){
  if(typeof raw.tenor!=="number"||!Number.isSafeInteger(raw.tenor)||raw.tenor<1||raw.tenor>120)return {error:"Tenor pembayaran tidak valid."};
  config.tenor=raw.tenor;
 }
 for(const k of moneyKeys){
  const v=raw[k];if(v===undefined)continue;
  if(typeof v!=="number"||!Number.isSafeInteger(v)||v<0||v>1_000_000_000_000)return {error:"Nominal simulasi harus berupa Rupiah bulat yang tidak negatif."};
  config[k]=v;
 }
 for(const k of idKeys){
  const v=raw[k];if(v===undefined)continue;
  if(typeof v!=="string"||v.length>250)return {error:"Pilihan program pembayaran tidak valid."};
  config[k]=v.trim();
 }
 // Trade-in bonus and promo overrides are not supplied by this new sales flow.
 config.tradeInBonus=0;config.promoDisabled=false;
 return {config};
}
export function validatePosPaymentCatalog(config:BatchPaymentConfig,data:{bankPromos?:BankPromo[];bnplProviders?:BnplProvider[];tradeInDevices?:TradeInDevice[]}):string|null{
 if(config.selectedBankId&&!(data.bankPromos||[]).some((b,i)=>String(b.Bank_ID||i)===config.selectedBankId||String(b.Bank_ID||b.Nama_Bank||i)===config.selectedBankId))return "Promo bank sudah berubah. Pilih ulang di simulasi.";
 if(config.selectedTradeInId&&!(data.tradeInDevices||[]).some((t,i)=>resolveTradeInId(t,i)===config.selectedTradeInId))return "Pilihan trade-in sudah berubah. Pilih ulang di simulasi.";
 if(config.paymentMethod==="CC_0"&&![3,6,12,24].includes(config.tenor))return "Pilih tenor kartu kredit yang tersedia.";
 if(config.paymentMethod==="BNPL"){
  const id=config.selectedBnplProgramId||config.selectedBnplId;
  const resolution=resolveBnplSelection(data.bnplProviders||[],id,config.tenor);
  if(!resolution.selectedEntry||!resolution.selectedEntryId||!resolution.availableTenors.includes(config.tenor))return "Pilih provider dan tenor BNPL yang tersedia.";
  if(id&&!resolution.groups.some(g=>g.partnerKey===id.toUpperCase()||g.representativeId===id||g.items.some(i=>i.id===id)))return "Program BNPL sudah berubah. Pilih ulang di simulasi.";
 }
 return null;
}
