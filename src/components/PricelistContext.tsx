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
  buildMasterCatalog,
  type CatalogKey,
  type MasterCatalog,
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
async function idbDel(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
    });
  } catch {
    /* abaikan */
  }
}

/* ---------- baca file Excel / CSV ---------- */

async function readWorkbook(buf: ArrayBuffer, fileName: string): Promise<SheetData> {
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

const AUTO_URLS = ["/data/master-pricelist.xlsx", "/data/master-pricelist.csv"];

/* ---------- context ---------- */

interface StoredMaster {
  sheetData: SheetData;
  fileNames: string[];
  updatedAt: number;
}

export interface PricelistContextValue {
  /** Katalog hasil parsing — pakai ini di SEMUA menu (komparasi, aksesoris, Qoala, simulasi, master). */
  catalog: MasterCatalog;
  sheetData: SheetData;
  hasData: boolean;
  loading: boolean;
  status: string;
  fileNames: string[];
  updatedAt: number | null;
  overrides: SheetOverrides;
  /** Upload 1 atau beberapa file; SELURUH data lama diganti dan semua menu langsung ter-update. */
  uploadFiles: (files: FileList | File[] | null) => Promise<void>;
  setOverride: (sheet: string, value: CatalogKey | "ignore" | "auto") => void;
  clearData: () => Promise<void>;
}

const Ctx = createContext<PricelistContextValue | null>(null);

export function PricelistProvider({ children }: { children: ReactNode }) {
  const [sheetData, setSheetData] = useState<SheetData>({});
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [overrides, setOverrides] = useState<SheetOverrides>({});
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");

  // Saat pertama dibuka: data tersimpan di browser → kalau tidak ada, coba file di public/data
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await idbGet<StoredMaster>("master");
      const savedOv = await idbGet<SheetOverrides>("overrides");
      if (cancelled) return;
      if (savedOv) setOverrides(savedOv);
      if (saved && Object.keys(saved.sheetData).length) {
        setSheetData(saved.sheetData);
        setFileNames(saved.fileNames);
        setUpdatedAt(saved.updatedAt);
        setStatus(`Dimuat dari penyimpanan browser (${saved.fileNames.join(", ")})`);
        return;
      }
      for (const url of AUTO_URLS) {
        try {
          const r = await fetch(url);
          if (!r.ok) continue;
          const d = await readWorkbook(await r.arrayBuffer(), url.split("/").pop()!);
          if (cancelled || !Object.keys(d).length) continue;
          setSheetData(d);
          setFileNames([url.split("/").pop()!]);
          setUpdatedAt(Date.now());
          setStatus(`Dimuat otomatis dari ${url}`);
          return;
        } catch {
          /* coba URL berikutnya */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const uploadFiles = useCallback(async (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    setLoading(true);
    setStatus("Membaca file…");
    try {
      let merged: SheetData = {};
      for (const f of list) merged = { ...merged, ...(await readWorkbook(await f.arrayBuffer(), f.name)) };
      const names = list.map((f) => f.name);
      const now = Date.now();
      setSheetData(merged);
      setFileNames(names);
      setUpdatedAt(now);
      setOverrides({});
      setStatus(`Berhasil: ${Object.keys(merged).length} sheet dari ${names.join(", ")}`);
      await idbSet("master", { sheetData: merged, fileNames: names, updatedAt: now } satisfies StoredMaster);
      await idbDel("overrides");
    } catch (e) {
      setStatus("Gagal membaca file: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLoading(false);
    }
  }, []);

  const setOverride = useCallback((sheet: string, value: CatalogKey | "ignore" | "auto") => {
    setOverrides((o) => {
      const n = { ...o };
      if (value === "auto") delete n[sheet];
      else n[sheet] = value;
      void idbSet("overrides", n);
      return n;
    });
  }, []);

  const clearData = useCallback(async () => {
    setSheetData({});
    setFileNames([]);
    setUpdatedAt(null);
    setOverrides({});
    setStatus("Data dihapus");
    await idbDel("master");
    await idbDel("overrides");
  }, []);

  const catalog = useMemo(() => buildMasterCatalog(sheetData, overrides), [sheetData, overrides]);

  const value = useMemo<PricelistContextValue>(
    () => ({
      catalog,
      sheetData,
      hasData: Object.keys(sheetData).length > 0,
      loading,
      status,
      fileNames,
      updatedAt,
      overrides,
      uploadFiles,
      setOverride,
      clearData,
    }),
    [catalog, sheetData, loading, status, fileNames, updatedAt, overrides, uploadFiles, setOverride, clearData]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePricelist(): PricelistContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePricelist harus dipakai di dalam <PricelistProvider> (bungkus di page.tsx).");
  return v;
}
