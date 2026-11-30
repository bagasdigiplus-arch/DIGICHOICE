'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { loadAllMasterData } from '@/utils/csvParser';
import { MasterDatabasePayload } from '@/types/ascg';
import ComparisonMatrixView from '@/components/ComparisonMatrixView';
import AccessoriesCatalogView from '@/components/AccessoriesCatalogView';
import PaymentSimulatorView from '@/components/PaymentSimulatorView';
import MasterPricelistView from '@/components/MasterPricelistView';

type MenuKey = 'comparison' | 'accessories' | 'simulator' | 'pricelist';

export default function DigiChoiceHomePage() {
  const [activeMenu, setActiveMenu] = useState<MenuKey>('comparison');
  const [data, setData] = useState<MasterDatabasePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const syncDatabase = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const payload = await loadAllMasterData();
      setData(payload);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyinkronkan Master Database.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    syncDatabase();
  }, [syncDatabase]);

  const navItems: { key: MenuKey; label: string; badge?: string }[] = [
    { key: 'comparison', label: 'Comparison Matrix' },
    {
      key: 'accessories',
      label: 'Accessories Catalog',
      badge: data ? `${data.accessories.length}` : undefined,
    },
    { key: 'simulator', label: 'Payment Simulator' },
    {
      key: 'pricelist',
      label: 'Master Pricelist',
      badge: data ? `${data.devices.length + data.accessories.length}` : undefined,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Fixed Left Sidebar */}
      <aside className="w-full md:w-64 md:fixed md:inset-y-0 bg-white dark:bg-slate-900 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between z-20">
        <div className="space-y-6">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-blue-600">
              Digiplus • Apple Smart Choice
            </span>
            <h1 className="text-xl font-black tracking-tight mt-0.5">DIGI CHOICE</h1>
          </div>

          <nav className="space-y-1.5">
            {navItems.map((item) => (
              <button
                key={item.key}
                onClick={() => setActiveMenu(item.key)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                  activeMenu === item.key
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{item.label}</span>
                {item.badge && (
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      activeMenu === item.key
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <button
            onClick={syncDatabase}
            disabled={loading}
            className="w-full py-2 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {loading ? 'Menyinkronkan...' : 'Sync Master Database'}
          </button>
          {data && (
            <p className="text-[11px] text-slate-400 text-center">
              Terakhir sync: {data.lastSyncedAt} WIB
            </p>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 md:ml-64 p-4 sm:p-6 lg:p-8 max-w-7xl">
        {errorMsg && (
          <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {errorMsg}
          </div>
        )}

        {loading && !data ? (
          <div className="py-20 text-center text-sm text-slate-500">
            Memuat seluruh article Device, Accessories, dan Tarif Proteksi Qoala...
          </div>
        ) : (
          data && (
            <>
              {activeMenu === 'comparison' && (
                <ComparisonMatrixView
                  devices={data.devices}
                  legacyDevices={data.legacyDevices}
                  essentialBundles={data.essentialBundles}
                  qoalaTiers={data.qoalaTiers}
                />
              )}
              {activeMenu === 'accessories' && (
                <AccessoriesCatalogView
                  accessories={data.accessories}
                  essentialBundles={data.essentialBundles}
                />
              )}
              {activeMenu === 'simulator' && (
                <PaymentSimulatorView
                  devices={data.devices}
                  accessories={data.accessories}
                  qoalaTiers={data.qoalaTiers}
                  promoPayments={data.promoPayments}
                  tradeInList={data.tradeInList}
                />
              )}
              {activeMenu === 'pricelist' && (
                <MasterPricelistView
                  devices={data.devices}
                  accessories={data.accessories}
                  qoalaTiers={data.qoalaTiers}
                />
              )}
            </>
          )
        )}
      </main>
    </div>
  );
}
