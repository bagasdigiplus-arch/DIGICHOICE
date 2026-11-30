'use client';

import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import {
  CartItem,
  MasterAccessory,
  MasterDevice,
  PromoPayment,
  QoalaTier,
  TradeInItem,
} from '@/types/ascg';
import { formatRupiah } from '@/utils/csvParser';

interface PaymentSimulatorViewProps {
  devices: MasterDevice[];
  accessories: MasterAccessory[];
  qoalaTiers: QoalaTier[];
  promoPayments: PromoPayment[];
  tradeInList: TradeInItem[];
  cart: CartItem[];
  onAddToCart: (item: Omit<CartItem, 'qty'>) => void;
  darkMode: boolean;
}

export default function PaymentSimulatorView({
  devices,
  qoalaTiers,
  promoPayments,
  tradeInList,
  cart,
  onAddToCart,
  darkMode,
}: PaymentSimulatorViewProps) {
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(devices[0]?.deviceId || '');
  const [selectedTradeInId, setSelectedTradeInId] = useState<string>('NONE');
  const [tradeInGrade, setTradeInGrade] = useState<'A' | 'B'>('A');
  const [selectedPromoId, setSelectedPromoId] = useState<string>(
    promoPayments[0]?.promoId || ''
  );
  const [selectedTenor, setSelectedTenor] = useState<number>(12);
  const [useCartMode, setUseCartMode] = useState<boolean>(cart.length > 0);
  const [addQoala24M, setAddQoala24M] = useState<boolean>(true);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.deviceId === selectedDeviceId) || devices[0],
    [devices, selectedDeviceId]
  );

  const matchedQoala = useMemo(() => {
    const basePrice = selectedDevice?.hargaNet || 15000000;
    return (
      qoalaTiers.find(
        (q) => basePrice >= q.minHargaDevice && basePrice <= q.maxHargaDevice
      ) || qoalaTiers[0]
    );
  }, [selectedDevice, qoalaTiers]);

  const activeTradeIn = useMemo(
    () => tradeInList.find((t) => t.tradeInId === selectedTradeInId),
    [tradeInList, selectedTradeInId]
  );

  const tradeInDeduction = useMemo(() => {
    if (!activeTradeIn) return 0;
    const buyback =
      tradeInGrade === 'A'
        ? activeTradeIn.estimasiBuybackGradeA
        : activeTradeIn.estimasiBuybackGradeB;
    return buyback + activeTradeIn.subsidiStore;
  }, [activeTradeIn, tradeInGrade]);

  const activePromo = useMemo(
    () => promoPayments.find((p) => p.promoId === selectedPromoId) || promoPayments[0],
    [promoPayments, selectedPromoId]
  );

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.priceNet * item.qty, 0),
    [cart]
  );

  const standaloneSubtotal = useMemo(() => {
    const devPrice = selectedDevice?.hargaNet || 0;
    const qoalaPrice = addQoala24M && matchedQoala ? matchedQoala.premi24Bulan : 0;
    return devPrice + qoalaPrice;
  }, [selectedDevice, addQoala24M, matchedQoala]);

  const grossTotal = useCartMode && cart.length > 0 ? cartSubtotal : standaloneSubtotal;

  const promoCashback = useMemo(() => {
    if (!activePromo) return 0;
    return grossTotal >= activePromo.minTransaksi ? activePromo.cashbackDiskon : 0;
  }, [activePromo, grossTotal]);

  const netFinanced = Math.max(0, grossTotal - tradeInDeduction - promoCashback);
  const adminFee = activePromo
    ? Math.round((netFinanced * activePromo.adminFeePersen) / 100)
    : 0;
  const finalPayable = netFinanced + adminFee;
  const monthlyInstallment =
    selectedTenor > 0 ? Math.round(finalPayable / selectedTenor) : finalPayable;

  // Hitung selisih cicilan bulanan untuk Qoala 24 Bulan (Framing cicilan ringan)
  const qoalaMonthlyDelta =
    matchedQoala && selectedTenor > 0
      ? Math.round(matchedQoala.premi24Bulan / selectedTenor)
      : 0;

  const cardBg = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Configuration Panel */}
      <div className={`lg:col-span-7 p-5 rounded-2xl border shadow-sm space-y-5 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/30 pb-3">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Calculator className="w-5 h-5 text-blue-500" />
            Simulator Cicilan CC 0%, BNPL & Trade-In Laku6
          </h2>

          {cart.length > 0 && (
            <div className="flex rounded-xl overflow-hidden border border-blue-500/40 text-xs font-bold">
              <button
                type="button"
                onClick={() => setUseCartMode(true)}
                className={`px-3 py-1.5 ${
                  useCartMode ? 'bg-blue-600 text-white' : 'text-blue-500'
                }`}
              >
                Gunakan Keranjang ({cart.length})
              </button>
              <button
                type="button"
                onClick={() => setUseCartMode(false)}
                className={`px-3 py-1.5 ${
                  !useCartMode ? 'bg-blue-600 text-white' : 'text-blue-500'
                }`}
              >
                Simulasi Unit Satuan
              </button>
            </div>
          )}
        </div>

        {/* Device Selection (if not using cart) */}
        {(!useCartMode || cart.length === 0) && (
          <div className="space-y-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
              1. Pilih Unit Perangkat Utama
            </label>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium ${inputBg}`}
            >
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.namaDevice} • {d.varianStorage} ({d.warna}) — {formatRupiah(d.hargaNet)}
                </option>
              ))}
            </select>

            {matchedQoala && (
              <label
                className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer ${
                  addQoala24M
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-slate-700/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={addQoala24M}
                    onChange={(e) => setAddQoala24M(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <div>
                    <p className="text-xs font-bold flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      Sertakan Proteksi Qoala 24 Bulan (Rekomendasi Utama)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Cuma tambah +{formatRupiah(qoalaMonthlyDelta)}/bulan di cicilan!
                    </p>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-emerald-500">
                  {formatRupiah(matchedQoala.premi24Bulan)}
                </span>
              </label>
            )}
          </div>
        )}

        {/* Trade-In Laku6 Section */}
        <div className="space-y-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
            2. Tukar Tambah / Trade-In Laku6 + Subsidi Store (Opsional)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={selectedTradeInId}
              onChange={(e) => setSelectedTradeInId(e.target.value)}
              className={`sm:col-span-2 px-3.5 py-2.5 rounded-xl border text-sm font-medium ${inputBg}`}
            >
              <option value="NONE">-- Tanpa Trade-In --</option>
              {tradeInList.map((t) => (
                <option key={t.tradeInId} value={t.tradeInId}>
                  {t.modelDevice} ({t.kapasitas}) — Est. s/d {formatRupiah(t.totalNilaiTradeIn)}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={selectedTradeInId === 'NONE'}
                onClick={() => setTradeInGrade('A')}
                className={`py-2 px-2 rounded-xl text-xs font-bold border ${
                  tradeInGrade === 'A' && selectedTradeInId !== 'NONE'
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'border-slate-600/40 opacity-60'
                }`}
              >
                Grade A (Mulus)
              </button>
              <button
                type="button"
                disabled={selectedTradeInId === 'NONE'}
                onClick={() => setTradeInGrade('B')}
                className={`py-2 px-2 rounded-xl text-xs font-bold border ${
                  tradeInGrade === 'B' && selectedTradeInId !== 'NONE'
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'border-slate-600/40 opacity-60'
                }`}
              >
                Grade B (Normal)
              </button>
            </div>
          </div>
        </div>

        {/* Payment Method & Tenor */}
        <div className="space-y-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-blue-500" />
            3. Skema Pembayaran & Tenor Cicilan
          </label>

          <select
            value={selectedPromoId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedPromoId(id);
              const found = promoPayments.find((p) => p.promoId === id);
              if (found && !found.tenorBulan.includes(selectedTenor)) {
                setSelectedTenor(found.tenorBulan[found.tenorBulan.length - 1] || 12);
              }
            }}
            className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium ${inputBg}`}
          >
            {promoPayments.map((p) => (
              <option key={p.promoId} value={p.promoId}>
                {p.metode} — {p.bankProvider} (Cashback s/d {formatRupiah(p.cashbackDiskon)})
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-2 pt-1">
            {(activePromo?.tenorBulan || [3, 6, 12, 18, 24]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTenor(t)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                  selectedTenor === t
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : darkMode
                    ? 'bg-slate-800 text-slate-300 border-slate-700'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                {t} Bulan
              </button>
            ))}
          </div>
          {activePromo && (
            <p className="text-xs text-slate-400">{activePromo.syaratKetentuan}</p>
          )}
        </div>
      </div>

      {/* Right Result Summary Card */}
      <div className={`lg:col-span-5 p-6 rounded-2xl border shadow-sm flex flex-col justify-between ${cardBg}`}>
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-700/30 pb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-500 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> Ringkasan Simulasi Pembayaran
            </span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-500">
              Tenor {selectedTenor}x
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-lg">
            <p className="text-xs uppercase tracking-wider opacity-85">
              Estimasi Cicilan per Bulan
            </p>
            <p className="text-3xl font-extrabold mt-1">
              {formatRupiah(monthlyInstallment)}
              <span className="text-sm font-normal opacity-85"> / bulan</span>
            </p>
            <p className="text-xs mt-2 opacity-90">
              {activePromo?.metode} • {activePromo?.bankProvider}
            </p>
          </div>

          <dl className="space-y-2.5 text-sm pt-2">
            <div className="flex justify-between">
              <dt className="text-slate-400">
                {useCartMode && cart.length > 0
                  ? `Subtotal Keranjang ETP (${cart.reduce((a, b) => a + b.qty, 0)} item)`
                  : 'Subtotal Unit & Proteksi'}
              </dt>
              <dd className="font-semibold">{formatRupiah(grossTotal)}</dd>
            </div>

            {tradeInDeduction > 0 && (
              <div className="flex justify-between text-amber-500">
                <dt>Potongan Trade-In + Subsidi Store</dt>
                <dd className="font-bold">- {formatRupiah(tradeInDeduction)}</dd>
              </div>
            )}

            {promoCashback > 0 && (
              <div className="flex justify-between text-emerald-500">
                <dt>Voucher / Cashback Bank</dt>
                <dd className="font-bold">- {formatRupiah(promoCashback)}</dd>
              </div>
            )}

            {adminFee > 0 && (
              <div className="flex justify-between text-slate-400">
                <dt>Biaya Layanan ({activePromo?.adminFeePersen}%)</dt>
                <dd>+ {formatRupiah(adminFee)}</dd>
              </div>
            )}

            <div className="flex justify-between pt-3 border-t border-slate-700/30 text-base font-extrabold">
              <dt>Total Pembiayaan Net</dt>
              <dd className="text-blue-500">{formatRupiah(finalPayable)}</dd>
            </div>
          </dl>
        </div>

        {!useCartMode && selectedDevice && (
          <button
            type="button"
            onClick={() => {
              onAddToCart({
                id: selectedDevice.deviceId,
                sku: selectedDevice.deviceId,
                barcodeEan: selectedDevice.barcodeEan,
                name: selectedDevice.namaDevice,
                variant: `${selectedDevice.varianStorage} • ${selectedDevice.warna}`,
                category: 'Device',
                priceSrp: selectedDevice.hargaSrp,
                priceNet: selectedDevice.hargaNet,
                meta: selectedDevice.statusStok,
              });
              if (addQoala24M && matchedQoala) {
                onAddToCart({
                  id: `${matchedQoala.qoalaId}-24M`,
                  sku: `${matchedQoala.qoalaId}-24M`,
                  name: 'Qoala Full Protection (24 Bulan)',
                  variant: matchedQoala.kategoriDevice,
                  category: 'Qoala',
                  priceSrp: matchedQoala.premi24Bulan,
                  priceNet: matchedQoala.premi24Bulan,
                  meta: '24 Bulan',
                });
              }
            }}
            className="mt-6 w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Simpan Simulasi ke Keranjang ETP</span>
          </button>
        )}
      </div>
    </div>
  );
}
