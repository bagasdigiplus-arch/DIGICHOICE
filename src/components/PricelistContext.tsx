"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  buildCatalogFromModules,
  MODULE_LABEL,
  type CatalogKey,
  type MasterCatalog,
  type ModuleData,
  type ModuleKey,
  type ModuleStore,
  type SheetData,
  type SheetOverrides,
} from "../utils/pricelistParser";

/* ---------- penyimpanan di browser (IndexedDB) agar data tidak hilang saat refresh ---------- */

const DB_NAME = "digichoice";
const STORE = "kv";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result as T | undefined);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return undefined;
  }
}
async function idbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* mode privat / storage penuh: data tetap jalan di memori */
  }
}

/* ---------- baca file Excel / CSV → { namaSheet: rows[] } ---------- */

export async function readWorkbook(buf: ArrayBuffer, fileName: string): Promise<SheetData> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "array" });
  const out: SheetData = {};
  const isCsv = /\.csv$/i.test(fileName);
  wb.SheetNames.forEach((n) => {
    out[isCsv ? fileName.replace(/\.[^.]+$/, "") : n] = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[n], {
      defval: "",
    });
  });
  return out;
}

/* ---------- context ---------- */

export interface ApplyResult {
  ok: boolean;
  message: string;
}

export interface PricelistContextValue {
  /** Katalog hasil parsing — pakai di SEMUA menu (komparasi, aksesoris, Qoala, simulasi, master). */
  catalog: MasterCatalog;
  /** Data mentah per modul (Devices, Accessories, Promo CC, BNPL, Trade In, Qoala). */
  modules: ModuleStore;
  /** Ambil data mentah satu modul — untuk Promo CC / BNPL / Trade In yang belum punya parser. */
  getModule: (key: ModuleKey) => ModuleData | undefined;
  hasData: boolean;
  overrides: SheetOverrides;

  /**
   * Dipanggil tombol "Terapkan ke Master Database App" di Sync Hub.
   * Membaca file, mengganti data modul tsb, menyimpan, dan SEMUA menu langsung ter-update.
   */
  applyModule: (module: ModuleKey, files: FileList | File[] | null) => Promise<ApplyResult>;
  /** Alternatif bila Sync Hub sudah punya hasil parsing sendiri. */
  applyModuleData: (module: ModuleKey, sheetData: SheetData, fileNames: string[]) => void;
  /** "Reset ke Data Bawaan": hapus data upload satu modul (atau semua bila module kosong). */
  resetModule: (module?: ModuleKey) => void;
  /** "Export Excel Saat Ini": unduh data modul yang sedang aktif. Mengembalikan false bila kosong. */
  exportModule: (module: ModuleKey) => Promise<boolean>;
  setOverride: (sheet: string, value: CatalogKey | "ignore" | "auto") => void;
}

const Ctx = createContext<PricelistContextValue | null>(null);

export function PricelistProvider({ children }: { children: ReactNode }) {
  const [modules, setModules] = useState<ModuleStore>({});
  const [overrides, setOverrides] = useState<SheetOverrides>({});
  const [ready, setReady] = useState(false);

  // Pulihkan data dari browser saat halaman dibuka
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await idbGet<ModuleStore>("modules");
      const ov = await idbGet<SheetOverrides>("overrides");
      if (cancelled) return;
      if (saved) setModules(saved);
      if (ov) setOverrides(ov);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Simpan setiap perubahan (setelah pemulihan selesai, supaya data lama tidak tertimpa kosong)
  useEffect(() => {
    if (ready) void idbSet("modules", modules);
  }, [modules, ready]);
  useEffect(() => {
    if (ready) void idbSet("overrides", overrides);
  }, [overrides, ready]);

  const applyModuleData = useCallback((module: ModuleKey, sheetData: SheetData, fileNames: string[]) => {
    setModules((m) => ({ ...m, [module]: { sheetData, fileNames, updatedAt: Date.now() } }));
    // pemetaan manual lama untuk modul ini sudah tidak berlaku
    setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(`${module}/`))));
  }, []);

  const applyModule = useCallback(
    async (module: ModuleKey, files: FileList | File[] | null): Promise<ApplyResult> => {
      const list = files ? Array.from(files) : [];
      if (!list.length) return { ok: false, message: "Belum ada file dipilih." };
      try {
        let merged: SheetData = {};
        for (const f of list) merged = { ...merged, ...(await readWorkbook(await f.arrayBuffer(), f.name)) };
        const sheets = Object.keys(merged).length;
        if (!sheets) return { ok: false, message: "File tidak berisi sheet yang bisa dibaca." };
        applyModuleData(module, merged, list.map((f) => f.name));
        return { ok: true, message: `${MODULE_LABEL[module]}: ${sheets} sheet dari ${list.map((f) => f.name).join(", ")} diterapkan.` };
      } catch (e) {
        return { ok: false, message: "Gagal membaca file: " + (e instanceof Error ? e.message : String(e)) };
      }
    },
    [applyModuleData]
  );

  const resetModule = useCallback((module?: ModuleKey) => {
    if (!module) {
      setModules({});
      setOverrides({});
      return;
    }
    setModules((m) => {
      const n = { ...m };
      delete n[module];
      return n;
    });
    setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(`${module}/`))));
  }, []);

  const setOverride = useCallback((sheet: string, value: CatalogKey | "ignore" | "auto") => {
    setOverrides((o) => {
      const n = { ...o };
      if (value === "auto") delete n[sheet];
      else n[sheet] = value;
      return n;
    });
  }, []);

  const catalog = useMemo(() => buildCatalogFromModules(modules, overrides), [modules, overrides]);

  const exportModule = useCallback(
    async (module: ModuleKey): Promise<boolean> => {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      const items =
        module === "devices" ? [...catalog.devices, ...catalog.legacy]
        : module === "accessories" ? catalog.accessories
        : module === "qoala" ? catalog.qoala
        : null;

      if (items) {
        if (!items.length) return false;
        const rows = items.map((i) => ({
          "SAP Article": i.sku,
          SAPDescription: i.fullName,
          Category: i.category,
          Brand: i.brand,
          "Normal Price": i.srp,
          "Promotion Price": i.promoPrice ?? "",
          UPC: i.upcEan ?? "",
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), `Master ${MODULE_LABEL[module]}`.slice(0, 31));
      } else {
        const d = modules[module];
        if (!d) return false;
        Object.entries(d.sheetData).forEach(([name, rows]) =>
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows ?? []), name.slice(0, 31) || "Sheet")
        );
      }
      XLSX.writeFile(wb, `master-${module}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      return true;
    },
    [catalog, modules]
  );

  const value = useMemo<PricelistContextValue>(
    () => ({
      catalog,
      modules,
      getModule: (key) => modules[key],
      hasData: Object.keys(modules).length > 0,
      overrides,
      applyModule,
      applyModuleData,
      resetModule,
      exportModule,
      setOverride,
    }),
    [catalog, modules, overrides, applyModule, applyModuleData, resetModule, exportModule, setOverride]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePricelist(): PricelistContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePricelist harus dipakai di dalam <PricelistProvider> (bungkus di page.tsx).");
  return v;
}
