import {normalizeCatalogQuarantine} from "./catalogQuarantine";
// IndexedDB + localStorage persistence helper so large master uploads (5,000+ SKUs)
// survive page reloads even when JSON exceeds localStorage's 5MB quota.

export const MASTER_CACHE_SCHEMA_VERSION = 2;

const DB_NAME = "digi_choice_master_idb_v1";
const STORE_NAME = "kv";
const RECORD_KEY = "master_bundle";

export function isValidMasterBundleSchema(bundle: unknown): boolean {
  if (!bundle || typeof bundle !== "object") return false;
  const obj = bundle as Record<string, unknown>;
  try{normalizeCatalogQuarantine(obj.catalogQuarantine);}catch{return false;}
  if (Number(obj.schemaVersion || 0) !== MASTER_CACHE_SCHEMA_VERSION) {
    return false;
  }
  if (Array.isArray(obj.devices) && obj.devices.length > 0) {
    const sample = obj.devices.find((d) => {
      if (!d || typeof d !== "object") return false;
      const item = d as Record<string, unknown>;
      return Number(item.MSRP_Normal || 0) > Number(item.Harga_SRP_Promo || 0);
    }) as Record<string, unknown> | undefined;
    if (sample && sample.Nominal_Diskon === undefined) {
      return false;
    }
  }
  if (Array.isArray(obj.accessories) && obj.accessories.length > 0) {
    const sample = obj.accessories.find((a) => {
      if (!a || typeof a !== "object") return false;
      const item = a as Record<string, unknown>;
      return Number(item.Harga_Normal || 0) > Number(item.Harga_Promo || 0);
    }) as Record<string, unknown> | undefined;
    if (sample && sample.Nominal_Diskon === undefined) {
      return false;
    }
  }
  return true;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMasterBundleIdb(bundle: unknown): Promise<void> {
  try {
    const payload =
      bundle && typeof bundle === "object"
        ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...(bundle as Record<string, unknown>) }
        : bundle;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(payload, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB failures in private mode
  }
}

export async function loadMasterBundleIdb<T = unknown>(): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearMasterBundleIdb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB failures
  }
}

