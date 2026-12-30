/**
 * DIGI CHOICE — Google Apps Script Backend Sync (Revisi 15 / T-05 Split Storage)
 * Spreadsheet target: "Master Database - DigiChoice"
 *
 * Perubahan Utama Revisi 15 (T-05):
 * 1. Memisahkan penyimpanan blob JSON besar (__DC_SYNC_STATE__) menjadi 4 tab terstruktur:
 *    - Store_Meta      : metadata key-value (version, dailyOps, staffPresets, chunked history/logs)
 *    - Active_Batches  : 1 baris per batch.id (update granular per batch)
 *    - SOH_Items       : 1 baris per normalizedSku (update delta qty saat COMPLETE_ETP / transaksi)
 *    - Active_Promos   : 1 baris per promo.id (ditulis ulang HANYA saat UPLOAD_PROMO / CLEAR_PROMO)
 * 2. Seluruh pembacaan dan penulisan memakai batched getValues() / setValues() untuk hemat kuota
 *    Sheets API dan menghindari batas 50.000 karakter per sel.
 * 3. Dual-read fallback otomatis ke tab lama __DC_SYNC_STATE__ bila 4 tab baru belum dibuat/kosong
 *    (mengembalikan legacyFallback: true dan warning jelas tanpa merusak data operasional aktif).
 * 4. Menyediakan fungsi migrasi 1-klik: migrateLegacyStateToSplitTabs().
 *
 * Cara Pasang / Update di Google Sheets:
 * 1. Buka Google Sheets "Master Database - DigiChoice"
 * 2. Klik Extensions -> Apps Script
 * 3. Ganti seluruh isi Code.gs dengan kode ini lalu Save (Ctrl+S)
 * 4. Project Settings -> Script Properties -> pastikan SYNC_SECRET sama dengan GOOGLE_APPS_SCRIPT_SECRET
 * 5. Deploy -> Manage deployments -> Edit (ikon pensil) -> Version: "New version" -> Deploy
 *    (Execute as: "Me", Who has access: "Anyone")
 * 6. Jalankan fungsi migrateLegacyStateToSplitTabs() sekali dari editor Apps Script untuk
 *    memigrasikan data dari __DC_SYNC_STATE__ ke 4 tab baru (tab lama TIDAK dihapus sebagai arsip rollback).
 */

var ALLOWED_PRICE_LIST_TABS = [
  "PRICE LIST APPLE DEVICE",
  "PRICE LIST ACCESSORIES",
  "PRICELIST VAS",
];

var SYNC_STATE_SHEET_NAME = "__DC_SYNC_STATE__";
var SYNC_CHUNK_CHAR_SIZE = 45000;
var SPLIT_SCHEMA_VERSION = "t05-v1";
var CELL_CHUNK_CHAR_SIZE = 40000;

var TAB_META = "Store_Meta";
var TAB_BATCHES = "Active_Batches";
var TAB_SOH = "SOH_Items";
var TAB_PROMOS = "Active_Promos";

var HEADER_META = ["key", "value", "updatedAt"];
var HEADER_BATCHES = [
  "batchId",
  "batchNumber",
  "staffName",
  "status",
  "version",
  "updatedAt",
  "createdAt",
  "etpCompletedAt",
  "itemsCount",
  "payloadJson",
];
var HEADER_SOH = [
  "normalizedSku",
  "sku",
  "productName",
  "itemType",
  "category",
  "lob",
  "brand",
  "onHandQty",
  "unitPrice",
  "updatedAt",
  "extraJson",
];
var HEADER_PROMOS = [
  "promoId",
  "code",
  "title",
  "scope",
  "promoType",
  "isActive",
  "discountType",
  "discountValue",
  "minTransaction",
  "periodLabel",
  "updatedAt",
  "payloadJson",
];

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function normalizeSkuKey_(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[\s\/-]+/g, "");
}

function safeGetLastRow_(sheet) {
  if (!sheet) return 0;
  if (typeof sheet.getLastRow === "function") {
    return sheet.getLastRow();
  }
  return 0;
}

function hideSheetSafely_(sheet) {
  try {
    if (sheet && typeof sheet.hideSheet === "function") {
      sheet.hideSheet();
    }
  } catch (err) {
    // ignore if sheet cannot be hidden
  }
}

function getOrCreateSyncSheet_(ss) {
  var sheet = ss.getSheetByName(SYNC_STATE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SYNC_STATE_SHEET_NAME);
    hideSheetSafely_(sheet);
    sheet.getRange(1, 1, 1, 4).setValues([[0, 0, "", 0]]);
  }
  return sheet;
}

function getOrCreateStructuredSheet_(ss, name, header) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    hideSheetSafely_(sheet);
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    if (typeof sheet.setFrozenRows === "function") {
      try {
        sheet.setFrozenRows(1);
      } catch (freezeErr) {
        // ignore
      }
    }
  } else if (safeGetLastRow_(sheet) === 0) {
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
  }
  return sheet;
}

function readSheetDataRows_(sheet, numCols) {
  if (!sheet) return [];
  var lastRow = safeGetLastRow_(sheet);
  if (lastRow <= 1) return [];
  return sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
}

function replaceSheetDataRows_(sheet, header, rows) {
  var numCols = header.length;
  var prevLastRow = safeGetLastRow_(sheet);
  var safeRows = Array.isArray(rows) ? rows : [];
  var normalizedRows = [];
  for (var i = 0; i < safeRows.length; i++) {
    var src = Array.isArray(safeRows[i]) ? safeRows[i] : [];
    var row = [];
    for (var c = 0; c < numCols; c++) {
      row.push(c < src.length && src[c] !== undefined && src[c] !== null ? src[c] : "");
    }
    normalizedRows.push(row);
  }

  var allRows = [header].concat(normalizedRows);
  sheet.getRange(1, 1, allRows.length, numCols).setValues(allRows);

  if (prevLastRow > allRows.length) {
    sheet
      .getRange(allRows.length + 1, 1, prevLastRow - allRows.length, numCols)
      .clearContent();
  }
}

function upsertRowsByKey_(sheet, header, incomingRows, keyColIdx) {
  if (!Array.isArray(incomingRows) || incomingRows.length === 0) return;
  var numCols = header.length;
  var existingRows = readSheetDataRows_(sheet, numCols);
  var indexByKey = {};
  for (var i = 0; i < existingRows.length; i++) {
    var k = String(existingRows[i][keyColIdx] || "").trim();
    if (k) indexByKey[k] = i;
  }

  var toAppend = [];
  var dirtyMin = -1;
  var dirtyMax = -1;

  for (var j = 0; j < incomingRows.length; j++) {
    var src = Array.isArray(incomingRows[j]) ? incomingRows[j] : [];
    var cleanRow = [];
    for (var c = 0; c < numCols; c++) {
      cleanRow.push(
        c < src.length && src[c] !== undefined && src[c] !== null ? src[c] : ""
      );
    }
    var key = String(cleanRow[keyColIdx] || "").trim();
    if (!key) continue;

    if (Object.prototype.hasOwnProperty.call(indexByKey, key)) {
      var idx = indexByKey[key];
      existingRows[idx] = cleanRow;
      if (dirtyMin === -1 || idx < dirtyMin) dirtyMin = idx;
      if (idx > dirtyMax) dirtyMax = idx;
    } else {
      indexByKey[key] = existingRows.length + toAppend.length;
      toAppend.push(cleanRow);
    }
  }

  if (dirtyMin !== -1 && dirtyMax >= dirtyMin) {
    var slice = existingRows.slice(dirtyMin, dirtyMax + 1);
    sheet.getRange(2 + dirtyMin, 1, slice.length, numCols).setValues(slice);
  }
  if (toAppend.length > 0) {
    sheet
      .getRange(2 + existingRows.length, 1, toAppend.length, numCols)
      .setValues(toAppend);
  }
}

function deleteRowsByKeys_(sheet, header, keysToDelete, keyColIdx) {
  if (!Array.isArray(keysToDelete) || keysToDelete.length === 0) return;
  var deleteSet = {};
  for (var d = 0; d < keysToDelete.length; d++) {
    var dk = String(keysToDelete[d] || "").trim();
    if (dk) deleteSet[dk] = true;
  }
  var numCols = header.length;
  var existingRows = readSheetDataRows_(sheet, numCols);
  if (existingRows.length === 0) return;

  var kept = [];
  var changed = false;
  for (var i = 0; i < existingRows.length; i++) {
    var rowKey = String(existingRows[i][keyColIdx] || "").trim();
    if (rowKey && deleteSet[rowKey]) {
      changed = true;
      continue;
    }
    kept.push(existingRows[i]);
  }
  if (changed) {
    replaceSheetDataRows_(sheet, header, kept);
  }
}

function upsertMetaWithPrefixCleanup_(sheet, metaRows, replacePrefixes) {
  var numCols = HEADER_META.length;
  var existingRows = readSheetDataRows_(sheet, numCols);
  var prefixList = Array.isArray(replacePrefixes) ? replacePrefixes : [];

  var filtered = [];
  for (var i = 0; i < existingRows.length; i++) {
    var key = String(existingRows[i][0] || "").trim();
    if (!key) continue;
    var shouldDrop = false;
    for (var p = 0; p < prefixList.length; p++) {
      if (prefixList[p] && key.indexOf(prefixList[p]) === 0) {
        shouldDrop = true;
        break;
      }
    }
    if (!shouldDrop) {
      filtered.push(existingRows[i]);
    }
  }

  var indexByKey = {};
  for (var j = 0; j < filtered.length; j++) {
    indexByKey[String(filtered[j][0] || "").trim()] = j;
  }

  var safeIncoming = Array.isArray(metaRows) ? metaRows : [];
  for (var m = 0; m < safeIncoming.length; m++) {
    var src = safeIncoming[m];
    if (!Array.isArray(src) || src.length < 2) continue;
    var mk = String(src[0] || "").trim();
    if (!mk) continue;
    var clean = [
      mk,
      src[1] !== undefined && src[1] !== null ? src[1] : "",
      src[2] !== undefined && src[2] !== null ? src[2] : "",
    ];
    if (Object.prototype.hasOwnProperty.call(indexByKey, mk)) {
      filtered[indexByKey[mk]] = clean;
    } else {
      indexByKey[mk] = filtered.length;
      filtered.push(clean);
    }
  }

  replaceSheetDataRows_(sheet, HEADER_META, filtered);
}

function applySohDeltaPatches_(sheet, deltas, updatedAt) {
  if (!Array.isArray(deltas) || deltas.length === 0) return;
  var lastRow = safeGetLastRow_(sheet);
  if (lastRow <= 1) return;

  var numRows = lastRow - 1;
  // Single batched read for keys (col A) and qty/price/updatedAt (cols H..J)
  var keysCol = sheet.getRange(2, 1, numRows, 1).getValues();
  var qtyBlock = sheet.getRange(2, 8, numRows, 3).getValues();

  var rowIndexByNormSku = {};
  for (var i = 0; i < keysCol.length; i++) {
    var norm = normalizeSkuKey_(keysCol[i][0]);
    if (norm) rowIndexByNormSku[norm] = i;
  }

  var dirtyMin = -1;
  var dirtyMax = -1;

  for (var d = 0; d < deltas.length; d++) {
    var patch = deltas[d];
    if (!patch || !patch.normalizedSku) continue;
    var targetKey = normalizeSkuKey_(patch.normalizedSku);
    if (!Object.prototype.hasOwnProperty.call(rowIndexByNormSku, targetKey)) {
      continue;
    }
    var rIdx = rowIndexByNormSku[targetKey];
    var currentQty = Number(qtyBlock[rIdx][0] || 0);
    if (!isFinite(currentQty)) currentQty = 0;

    var nextQty;
    if (isFinite(Number(patch.absoluteQty))) {
      nextQty = Math.max(0, Number(patch.absoluteQty));
    } else {
      nextQty = Math.max(0, currentQty + Number(patch.deltaQty || 0));
    }

    qtyBlock[rIdx][0] = nextQty;
    qtyBlock[rIdx][2] = updatedAt || new Date().toISOString();

    if (dirtyMin === -1 || rIdx < dirtyMin) dirtyMin = rIdx;
    if (rIdx > dirtyMax) dirtyMax = rIdx;
  }

  if (dirtyMin !== -1 && dirtyMax >= dirtyMin) {
    var slice = qtyBlock.slice(dirtyMin, dirtyMax + 1);
    sheet.getRange(2 + dirtyMin, 8, slice.length, 3).setValues(slice);
  }
}

function readSplitMeta_(ss) {
  var metaSheet = ss.getSheetByName(TAB_META);
  if (!metaSheet || safeGetLastRow_(metaSheet) <= 1) {
    return null;
  }
  var rows = readSheetDataRows_(metaSheet, HEADER_META.length);
  var map = {};
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] || "").trim();
    if (k) map[k] = rows[i][1];
  }
  var version = Number(map.version || 0);
  if (!isFinite(version) || version <= 0) {
    return null;
  }
  return {
    version: version,
    masterRevision: Number(map.masterRevision || 0),
    updatedAt: String(map.updatedAt || ""),
    sohExplicitlyCleared: String(map.sohExplicitlyCleared || "") === "true",
    promoExplicitlyCleared: String(map.promoExplicitlyCleared || "") === "true",
    rows: rows,
  };
}

function readSplitTables_(ss) {
  var metaInfo = readSplitMeta_(ss);
  if (!metaInfo) return null;
  var batchesSheet = ss.getSheetByName(TAB_BATCHES);
  var sohSheet = ss.getSheetByName(TAB_SOH);
  var promosSheet = ss.getSheetByName(TAB_PROMOS);

  return {
    meta: metaInfo,
    tables: {
      storeMeta: metaInfo.rows,
      activeBatches: readSheetDataRows_(batchesSheet, HEADER_BATCHES.length),
      sohItems: readSheetDataRows_(sohSheet, HEADER_SOH.length),
      activePromos: readSheetDataRows_(promosSheet, HEADER_PROMOS.length),
    },
  };
}

function readSyncStateMetaAndBody_(sheet, includeBody) {
  var metaValues = sheet.getRange(1, 1, 1, 4).getValues()[0];
  var version = Number(metaValues[0] || 0);
  var masterRevision = Number(metaValues[1] || 0);
  var updatedAt = String(metaValues[2] || "");
  var chunkCount = Number(metaValues[3] || 0);

  if (!isFinite(version) || version < 0) version = 0;
  if (!isFinite(masterRevision) || masterRevision < 0) masterRevision = 0;
  if (!isFinite(chunkCount) || chunkCount < 0) chunkCount = 0;

  var stateJson = "";
  if (includeBody && chunkCount > 0) {
    var chunkValues = sheet.getRange(2, 1, chunkCount, 1).getValues();
    var parts = [];
    for (var i = 0; i < chunkValues.length; i++) {
      parts.push(String(chunkValues[i][0] || ""));
    }
    stateJson = parts.join("");
  }

  return {
    version: version,
    masterRevision: masterRevision,
    updatedAt: updatedAt,
    chunkCount: chunkCount,
    stateJson: stateJson,
  };
}

function chunkStringForMeta_(raw) {
  if (!raw) return [];
  var out = [];
  for (var offset = 0; offset < raw.length; offset += CELL_CHUNK_CHAR_SIZE) {
    out.push(raw.slice(offset, offset + CELL_CHUNK_CHAR_SIZE));
  }
  return out;
}

function writeStateObjectToSplitTabs_(ss, stateObj, updatedAtIso) {
  var updatedAt = updatedAtIso || String(stateObj.updatedAt || new Date().toISOString());
  var metaSheet = getOrCreateStructuredSheet_(ss, TAB_META, HEADER_META);
  var batchesSheet = getOrCreateStructuredSheet_(ss, TAB_BATCHES, HEADER_BATCHES);
  var sohSheet = getOrCreateStructuredSheet_(ss, TAB_SOH, HEADER_SOH);
  var promosSheet = getOrCreateStructuredSheet_(ss, TAB_PROMOS, HEADER_PROMOS);

  var metaRows = [
    ["schemaVersion", SPLIT_SCHEMA_VERSION, updatedAt],
    ["version", Number(stateObj.version || 1), updatedAt],
    ["revisionEpoch", String(stateObj.revisionEpoch || ""), updatedAt],
    ["nextBatchNumber", Number(stateObj.nextBatchNumber || 1), updatedAt],
    ["masterRevision", Number(stateObj.masterRevision || 0), updatedAt],
    ["updatedAt", updatedAt, updatedAt],
    ["sohExplicitlyCleared", stateObj.sohExplicitlyCleared ? "true" : "false", updatedAt],
    ["promoExplicitlyCleared", stateObj.promoExplicitlyCleared ? "true" : "false", updatedAt],
    ["dailyOps", JSON.stringify(stateObj.dailyOps || {}), updatedAt],
    ["staffPresets", JSON.stringify(stateObj.staffPresets || []), updatedAt],
  ];

  var historyChunks = chunkStringForMeta_(
    JSON.stringify(Array.isArray(stateObj.activityHistory) ? stateObj.activityHistory : [])
  );
  metaRows.push(["activityHistory_chunkCount", historyChunks.length, updatedAt]);
  for (var hi = 0; hi < historyChunks.length; hi++) {
    metaRows.push(["activityHistory_" + hi, historyChunks[hi], updatedAt]);
  }

  var logChunks = chunkStringForMeta_(
    JSON.stringify(
      Array.isArray(stateObj.sohDeductionLogs) ? stateObj.sohDeductionLogs : []
    )
  );
  metaRows.push(["sohDeductionLogs_chunkCount", logChunks.length, updatedAt]);
  for (var li = 0; li < logChunks.length; li++) {
    metaRows.push(["sohDeductionLogs_" + li, logChunks[li], updatedAt]);
  }

  var batchList = Array.isArray(stateObj.batches) ? stateObj.batches : [];
  var batchRows = [];
  for (var b = 0; b < batchList.length; b++) {
    var batch = batchList[b];
    if (!batch || !batch.id) continue;
    batchRows.push([
      String(batch.id),
      Number(batch.batchNumber || 0),
      String(batch.staffName || ""),
      String(batch.status || "Hold"),
      Number(batch.version || 1),
      String(batch.updatedAt || updatedAt),
      String(batch.createdAt || ""),
      String(batch.etpCompletedAt || ""),
      Array.isArray(batch.items) ? batch.items.length : 0,
      JSON.stringify(batch),
    ]);
  }

  var sohList = Array.isArray(stateObj.sohItems) ? stateObj.sohItems : [];
  var sohRows = [];
  for (var s = 0; s < sohList.length; s++) {
    var item = sohList[s];
    if (!item || !item.sku) continue;
    var sku = String(item.sku).trim();
    var normSku = normalizeSkuKey_(sku);
    if (!normSku) continue;
    var extra = {};
    var keys = Object.keys(item);
    for (var ek = 0; ek < keys.length; ek++) {
      var prop = keys[ek];
      if (
        prop !== "sku" &&
        prop !== "productName" &&
        prop !== "itemType" &&
        prop !== "category" &&
        prop !== "lob" &&
        prop !== "brand" &&
        prop !== "onHandQty" &&
        prop !== "unitPrice" &&
        item[prop] !== undefined
      ) {
        extra[prop] = item[prop];
      }
    }
    var extraJson = Object.keys(extra).length > 0 ? JSON.stringify(extra) : "";
    sohRows.push([
      normSku,
      sku,
      String(item.productName || ""),
      String(item.itemType || ""),
      String(item.category || ""),
      String(item.lob || ""),
      String(item.brand || ""),
      isFinite(Number(item.onHandQty)) ? Number(item.onHandQty) : 0,
      isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0,
      updatedAt,
      extraJson,
    ]);
  }

  var promoList = Array.isArray(stateObj.activePromos) ? stateObj.activePromos : [];
  var promoRows = [];
  for (var pr = 0; pr < promoList.length; pr++) {
    var promo = promoList[pr];
    if (!promo || !promo.id) continue;
    promoRows.push([
      String(promo.id),
      String(promo.code || ""),
      String(promo.title || ""),
      String(promo.scope || ""),
      String(promo.promoType || ""),
      Boolean(promo.isActive),
      String(promo.discountType || ""),
      isFinite(Number(promo.discountValue)) ? Number(promo.discountValue) : 0,
      isFinite(Number(promo.minTransaction)) ? Number(promo.minTransaction) : 0,
      String(promo.periodLabel || ""),
      updatedAt,
      JSON.stringify(promo),
    ]);
  }

  replaceSheetDataRows_(metaSheet, HEADER_META, metaRows);
  replaceSheetDataRows_(batchesSheet, HEADER_BATCHES, batchRows);
  replaceSheetDataRows_(sohSheet, HEADER_SOH, sohRows);
  replaceSheetDataRows_(promosSheet, HEADER_PROMOS, promoRows);

  return {
    metaRows: metaRows.length,
    batchRows: batchRows.length,
    sohRows: sohRows.length,
    promoRows: promoRows.length,
  };
}

/**
 * Fungsi migrasi 1-klik yang dapat dijalankan manual dari editor Apps Script.
 * Membaca state dari tab lama __DC_SYNC_STATE__ lalu menyalinnya ke 4 tab split T-05.
 * Tab lama __DC_SYNC_STATE__ TIDAK dihapus agar tetap tersedia sebagai arsip rollback.
 */
function migrateLegacyStateToSplitTabs() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var actual = configuredOpsSpreadsheet_();
    if (readSplitMeta_(actual)) return {ok:false,reason:"Split state already active. Migration blocked."};
    var tx = beginAtomicOps_(actual);
    var ss = tx.workbook;
    var legacySheet = ss.getSheetByName(SYNC_STATE_SHEET_NAME);
    if (!legacySheet) {
      var emptyResult = {
        ok: false,
        reason: "Tab lama __DC_SYNC_STATE__ tidak ditemukan.",
      };
      Logger.log(JSON.stringify(emptyResult));
      return emptyResult;
    }

    var legacy = readSyncStateMetaAndBody_(legacySheet, true);
    if (!legacy.stateJson || legacy.version <= 0) {
      var noDataResult = {
        ok: false,
        reason: "Tab __DC_SYNC_STATE__ kosong (version 0).",
      };
      Logger.log(JSON.stringify(noDataResult));
      return noDataResult;
    }

    var stateObj = JSON.parse(legacy.stateJson);
    stateObj.version = legacy.version;
    stateObj.masterRevision = legacy.masterRevision;
    stateObj.updatedAt = legacy.updatedAt || new Date().toISOString();

    var counts = writeStateObjectToSplitTabs_(ss, stateObj, stateObj.updatedAt);
    tx.commit();

    var result = {
      ok: true,
      schemaVersion: SPLIT_SCHEMA_VERSION,
      migratedVersion: legacy.version,
      counts: counts,
    };
    Logger.log(JSON.stringify(result));
    return result;
  } finally {
    lock.releaseLock();
  }
}

// Revisi 17: private operational workbook and atomic cross-tab writes.
// Enable the Google Sheets advanced service (Sheets v4) before deploying.
var OPS_WORKBOOK_KEY = 'DC_OPS_SPREADSHEET_ID';
var CATALOG_WORKBOOK_KEY = 'DC_CATALOG_SPREADSHEET_ID';
var STAFF_DIRECTORY_TAB = "Daftar Nama Sales Aktif";
var LEGACY_STAFF_DIRECTORY_TAB = "9. Master Staff";
var OPS_TABLES = [TAB_META,TAB_BATCHES,TAB_SOH,TAB_PROMOS,SYNC_STATE_SHEET_NAME,STAFF_DIRECTORY_TAB];
var CATALOG_TAB_IDS = {PRICE_LIST_APPLE_DEVICE:895393787, PRICE_LIST_ACCESSORIES:1965063687, MASTER_DEVICES:0, COMPARISON_MATRIX:1014601533, MASTER_ACCESSORIES:101, ESSENTIAL_BUNDLES:103, PROTEKSI_QOALA:102, PROMO_CC_BNPL:104, TRADEIN_LAKU6:105, SIMULASI_ETP_TESTER:106, MASTER_PROMO_ACC:1196773156, MASTER_VAS:1216494634, PRODUK_FOKUS:934648130, LEGACY_APPLE_DEVICES:1471052982};
function getCatalogRows_(key) {
  if(!Object.prototype.hasOwnProperty.call(CATALOG_TAB_IDS,key) && key!=="PRICE_LIST_QOALA") return {ok:false,code:"FORBIDDEN_TAB"};
  var workbook=configuredCatalogSpreadsheet_();
  var sheet=key==="PRICE_LIST_QOALA"?workbook.getSheetByName("PRICE LIST QOALA"):workbook.getSheets().filter(function(s){return s.getSheetId()===CATALOG_TAB_IDS[key];})[0];
  return sheet ? {ok:true,rows:sheet.getDataRange().getDisplayValues()} : {ok:false,code:"TAB_NOT_FOUND"};
}
// Read only the explicitly configured source and one product-training tab.
// No operational rows, staff information, other tab contents, or sheet writes.
function getAccessoryAdvantages_() {
  var props=PropertiesService.getScriptProperties();
  var id=String(props.getProperty("DC_RAW_CATALOG_SPREADSHEET_ID")||"").trim();
  if(!id||id===String(props.getProperty(OPS_WORKBOOK_KEY)||""))return {ok:false,code:"RAW_CATALOG_REQUIRED"};
  var sheet=SpreadsheetApp.openById(id).getSheetByName("14. Keunggulan Brand Aksesoris");
  if(!sheet||sheet.getSheetId()!==1525250123)return {ok:false,code:"TAB_NOT_FOUND"};
  var count=sheet.getLastRow();
  if(count<2||count>3001||sheet.getLastColumn()<8)return {ok:false,code:"INVALID_BENEFIT_ROWS"};
  var columns=sheet.getRange(1,1,count,8).getDisplayValues();
  var h=columns.shift();
  if(h[1]!=="Brand"||h[2]!=="Tipe Aksesoris"||h[3]!=="Keunggulan Utama (Official Website)"||h[4]!=="Teknologi / Seri Andalan"||h[6]!=="Tipe Grup"||h[7]!=="Seri / Varian Kunci")return {ok:false,code:"INVALID_BENEFIT_HEADER"};
  var rows=columns.filter(function(r){return r[1]||r[3];}).map(function(r){return [r[1],r[6],r[2],r[7],r[3],r[4]];});
  if(!rows.length||rows.some(function(r){return !r[0].trim()||!r[1].trim()||!r[2].trim()||!r[4].trim()||r.some(function(v){return v.length>2000;});}))return {ok:false,code:"INVALID_BENEFIT_ROWS"};
  return {ok:true,rows:rows};
}
function configuredOpsSpreadsheet_() {
  var properties = PropertiesService.getScriptProperties();
  var id = String(properties.getProperty(OPS_WORKBOOK_KEY)||'').trim();
  var catalogId = String(properties.getProperty(CATALOG_WORKBOOK_KEY)||'').trim();
  if (!id || !catalogId || id === catalogId) throw new Error('Private operational workbook must be configured separately from catalog.');
  if (!isPrivateMasterFile_(DriveApp.getFileById(id))) throw new Error('Operational workbook must be owner-private.');
  return SpreadsheetApp.openById(id);
}
function configuredCatalogSpreadsheet_() {
  var id=String(PropertiesService.getScriptProperties().getProperty(CATALOG_WORKBOOK_KEY)||'').trim();
  if (!id) throw new Error('Catalog workbook is not configured.');
  if (!isPrivateMasterFile_(DriveApp.getFileById(id))) throw new Error('Catalog workbook must be owner-private.');
  return SpreadsheetApp.openById(id);
}
// A transaction presents the existing helpers with an in-memory Sheet interface.
// No real spreadsheet cells are modified before one atomic Sheets batchUpdate.
function beginAtomicOps_(ss) {
  var states={}, usedIds={}, requests=[];
  ss.getSheets().forEach(function(s){usedIds[s.getSheetId()]=true;});
  function virtualSheet(name, actual) {
    if (OPS_TABLES.indexOf(name)===-1) throw new Error('Unexpected operational tab.');
    if (states[name]) return states[name].view;
    var id, rowCount, colCount, rows=[];
    if(actual) {
      id=actual.getSheetId(); rowCount=actual.getMaxRows(); colCount=actual.getMaxColumns();
      var lr=actual.getLastRow(), lc=actual.getLastColumn();
      if(lr>0&&lc>0) rows=actual.getRange(1,1,lr,lc).getValues();
    } else {
      id=1; while(usedIds[id]) id++; usedIds[id]=true;
      rowCount=1000; colCount=12;
      requests.push({addSheet:{properties:{sheetId:id,title:name,hidden:true,gridProperties:{rowCount:rowCount,columnCount:colCount}}}});
    }
    var map={id:id,rows:rows,rowCount:rowCount,colCount:colCount};
    function ensure(r,c) {
      if(r>map.rowCount){requests.push({appendDimension:{sheetId:id,dimension:'ROWS',length:r-map.rowCount}});map.rowCount=r;}
      if(c>map.colCount){requests.push({appendDimension:{sheetId:id,dimension:'COLUMNS',length:c-map.colCount}});map.colCount=c;}
    }
    function encode(v){
      if(v===undefined||v===null||v==='')return {};
      if(typeof v==='number') {if(!isFinite(v))throw new Error('Non-finite cell.');return {userEnteredValue:{numberValue:v}};}
      if(typeof v==='boolean')return {userEnteredValue:{boolValue:v}};
      if(v instanceof Date)v=v.toISOString();
      if(typeof v!=='string')throw new Error('Unsupported cell type.');
      if(v.length>50000)throw new Error('Cell exceeds 50,000 character limit.');
      // Literal stringValue: never interpret imported text as a formula.
      return {userEnteredValue:{stringValue:v}};
    }
    function get(r,c){return rows[r-1]&&rows[r-1][c-1]!==undefined?rows[r-1][c-1]:'';}
    function range(r,c,n,m){
      if(!Number.isSafeInteger(r)||!Number.isSafeInteger(c)||!Number.isSafeInteger(n)||!Number.isSafeInteger(m)||Math.min(r,c,n,m)<1)throw new Error('Invalid range.');
      function write(vals){
        if(vals.length!==n||vals.some(function(row){return !Array.isArray(row)||row.length!==m;}))throw new Error('Range shape mismatch.');
        var encoded=vals.map(function(row){return {values:row.map(encode)};});
        ensure(r+n-1,c+m-1);
        requests.push({updateCells:{start:{sheetId:id,rowIndex:r-1,columnIndex:c-1},rows:encoded,fields:'userEnteredValue'}});
        vals.forEach(function(row,i){if(!rows[r+i-1])rows[r+i-1]=[];row.forEach(function(v,j){rows[r+i-1][c+j-1]=v===null||v===undefined?'':v;});});
      }
      return {getValues:function(){var result=[];for(var i=0;i<n;i++){var row=[];for(var j=0;j<m;j++)row.push(get(r+i,c+j));result.push(row);}return result;},setValues:write,clearContent:function(){var values=[];for(var i=0;i<n;i++)values.push(new Array(m).fill(''));write(values);}};
    }
    map.view={getLastRow:function(){for(var i=rows.length-1;i>=0;i--)if(rows[i]&&rows[i].some(function(v){return v!==''&&v!==undefined&&v!==null;}))return i+1;return 0;},getRange:range,hideSheet:function(){},setFrozenRows:function(n){requests.push({updateSheetProperties:{properties:{sheetId:id,gridProperties:{frozenRowCount:n}},fields:'gridProperties.frozenRowCount'}});}};
    states[name]=map;return map.view;
  }
  var workbook={getSheetByName:function(name){if(states[name])return states[name].view;var s=ss.getSheetByName(name);return s?virtualSheet(name,s):null;},insertSheet:function(name){if(states[name]||ss.getSheetByName(name))throw new Error('Sheet exists.');return virtualSheet(name,null);}};
  return {workbook:workbook,commit:function(){if(!requests.length)return;var body={requests:requests};if(JSON.stringify(body).length>8000000)throw new Error('Atomic update too large; no partial write performed.');Sheets.Spreadsheets.batchUpdate(body,ss.getId());}};
}

// Editor-only rehearsal. Never changes live pointer, source rows, or sharing.
// Source/target must be pinned independently in Script Properties by the owner.
function stagePrivateOperationalMigration() {
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    var props=PropertiesService.getScriptProperties();
    var sourceId=String(props.getProperty("DC_MIGRATION_SOURCE_ID")||"").trim();
    var targetId=String(props.getProperty("DC_MIGRATION_STAGE_ID")||"").trim();
    var currentId=String(props.getProperty(OPS_WORKBOOK_KEY)||"").trim();
    if(!sourceId||!targetId||sourceId===targetId||targetId===currentId)throw new Error("Distinct source and inactive staging workbook required.");
    if(!isPrivateMasterFile_(DriveApp.getFileById(targetId)))throw new Error("Staging workbook must be owner-private.");
    var source=SpreadsheetApp.openById(sourceId), target=SpreadsheetApp.openById(targetId);
    var sourceSplit=readSplitMeta_(source),legacySheet=source.getSheetByName(SYNC_STATE_SHEET_NAME);
    var legacyVersion=legacySheet?readSyncStateMetaAndBody_(legacySheet,false).version:0;
    if(!sourceSplit&&!legacyVersion)throw new Error("No authoritative operational state found.");
    if(sourceSplit&&[TAB_META,TAB_BATCHES,TAB_SOH,TAB_PROMOS].some(function(name){return !source.getSheetByName(name);}))throw new Error("Incomplete split storage; reconcile before migration.");
    function capture(workbook) {
      // SpreadsheetApp can return cached data in the same invocation after a
      // Sheets API batchUpdate. Use the same fresh API for both fingerprints.
      var id=workbook.getId();
      var info=Sheets.Spreadsheets.get(id,{fields:"sheets(properties(title))"});
      var available=(info.sheets||[]).map(function(sheet){return sheet.properties.title;});
      var snapshot={};
      OPS_TABLES.forEach(function(name){
        var sourceName=name;
        if(name===STAFF_DIRECTORY_TAB && available.indexOf(name)===-1 && available.indexOf(LEGACY_STAFF_DIRECTORY_TAB)!==-1)sourceName=LEGACY_STAFF_DIRECTORY_TAB;
        if(available.indexOf(sourceName)===-1)return;
        var result=Sheets.Spreadsheets.Values.get(id,"'"+sourceName.replace(/'/g,"''")+"'",{valueRenderOption:name===STAFF_DIRECTORY_TAB?"FORMATTED_VALUE":"UNFORMATTED_VALUE"});
        var rows=result.values||[];
        if(!rows.length)return;
        var cols=Math.max.apply(null,rows.map(function(row){return row.length;}));
        if(!cols)return;
        snapshot[name]=rows.map(function(row){var fixed=[];for(var c=0;c<cols;c++)fixed.push(c<row.length?row[c]:"");return fixed;});
      });
      return snapshot;
    }
    var before=capture(source);
    if(!before[STAFF_DIRECTORY_TAB]||before[STAFF_DIRECTORY_TAB].length<2)throw new Error("Staff roster missing.");
    var fingerprint=masterHash_(JSON.stringify(before));
    var existing=capture(target);
    var exact=masterHash_(JSON.stringify(existing))===fingerprint;
    if(Object.keys(existing).length&&!exact)throw new Error("Staging contains divergent data. No overwrite allowed.");
    if(!exact){
      var tx=beginAtomicOps_(target);
      Object.keys(before).forEach(function(name){
        var sheet=tx.workbook.getSheetByName(name)||tx.workbook.insertSheet(name),rows=before[name];
        sheet.getRange(1,1,rows.length,rows[0].length).setValues(rows);
      });
      tx.commit();
    }
    if(masterHash_(JSON.stringify(capture(target)))!==fingerprint||masterHash_(JSON.stringify(capture(source)))!==fingerprint)throw new Error("Source or staging changed: no migration pointer was activated.");
    var counts={};Object.keys(before).forEach(function(name){counts[name]=before[name].length;});
    return {ok:true,activeVersion:sourceSplit?sourceSplit.version:legacyVersion,storageFormat:sourceSplit?"split_v1":"legacy_blob",fingerprint:fingerprint,counts:counts,unchanged:exact,activated:false};
  }finally{lock.releaseLock();}
}
function doGet() {
  // Unauthenticated health check deliberately does not read private workbooks.
  return jsonResponse_({
    ok: true,
    service: "DigiChoice Master Database Sync",
    version: "revisi-20-upload-hotfix-1"
  });
}

// Revisi 16: immutable private Drive master snapshots. Only pointer metadata
// lives in Script Properties. Do not store this bundle in publicly shared tabs.
var MASTER_POINTER_PROPERTY = "DC_PRIVATE_MASTER_POINTER_V1";
function masterHash_(json) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, json, Utilities.Charset.UTF_8)
    .map(function(b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); }).join("");
}
function masterPointer_() {
  var raw = PropertiesService.getScriptProperties().getProperty(MASTER_POINTER_PROPERTY);
  if (!raw) return null;
  var p = JSON.parse(raw);
  if (!p || !p.fileId || !p.sha || !Number.isSafeInteger(p.version) || p.version < 1)
    throw new Error("Pointer master tidak valid; tidak boleh direset otomatis.");
  return p;
}
function isPrivateMasterFile_(file) {
  var owner = file.getOwner();
  if (!owner || !owner.getEmail()) return false;
  var email = owner.getEmail();
  return file.getSharingAccess() === DriveApp.Access.PRIVATE &&
    file.getEditors().every(function(user){return user.getEmail()===email;}) &&
    file.getViewers().every(function(user){return user.getEmail()===email;});
}
function readPrivateMaster_(pointer) {
  var file = DriveApp.getFileById(pointer.fileId);
  if (!isPrivateMasterFile_(file)) {
    throw new Error("File master tidak privat. Operasi dibatalkan.");
  }
  var raw = file.getBlob().getDataAsString("UTF-8");
  if (masterHash_(raw) !== pointer.sha) throw new Error("Checksum master tidak cocok. Versi tidak digunakan.");
  return raw;
}
function getPrivateMasterResponse_() {
  var p = masterPointer_();
  return p ? {ok:true,quarantineGuardVersion:1,masterBundleVersion:p.version,masterBundleJson:readPrivateMaster_(p),masterBundleSha:p.sha}
    : {ok:true,quarantineGuardVersion:1,empty:true,masterBundleVersion:0};
}
function quarantineManifestPreserved_(oldRaw,next,allowResolution){
  if(!oldRaw)return true;
  var prev=JSON.parse(oldRaw).catalogQuarantine,after=next.catalogQuarantine;
  if(!prev&&!after)return true;if(!prev||!after)return false;
  var p=JSON.parse(JSON.stringify(prev)),n=JSON.parse(JSON.stringify(after)),pr=p.resolved||[],nr=n.resolved||[];delete p.resolved;delete n.resolved;
  function sig(q){return JSON.stringify([q.version,q.sourceSha256,q.manifestSha256,(q.entries||[]).map(function(e){return [e.catalog,e.sku,e.reason];}),q.counts&&q.counts.vas,q.counts&&q.counts.accessory]);}
  function resolvedSig(e){return JSON.stringify([e.catalog,e.sku,e.sourceSha256,e.resolvedAt,e.resolvedBy]);}
  if(sig(p)!==sig(n)||!Array.isArray(pr)||!Array.isArray(nr)||nr.length<pr.length)return false;
  for(var i=0;i<pr.length;i++)if(resolvedSig(pr[i])!==resolvedSig(nr[i]))return false;
  if(nr.length>pr.length&&!allowResolution)return false;
  var seen={};for(var j=0;j<nr.length;j++){var resolution=nr[j],key=String(resolution.catalog||"")+":"+String(resolution.sku||"").toUpperCase();if(seen[key]||!p.entries.some(function(e){return String(e.catalog)+":"+String(e.sku).toUpperCase()===key;})||!/^[a-f0-9]{64}$/i.test(String(resolution.sourceSha256||"")))return false;seen[key]=true;}
  return true;
}
function publishPrivateMaster_(body,rawFinalizing) {
  if(rawPending_()&&rawFinalizing!==true)return {ok:false,code:"RAW_TRANSACTION_PENDING",error:"Transaksi RAW masih diproses; Master lama dipertahankan."};
  var raw = typeof body.masterBundleJson === "string" ? body.masterBundleJson : "";
  if (!raw || raw.length > 6000000) return {ok:false,code:"INVALID_MASTER",error:"Ukuran master tidak valid."};
  var bundle = JSON.parse(raw);
  if (!bundle || !Array.isArray(bundle.devices) || !bundle.devices.length ||
      !Array.isArray(bundle.accessories) || !bundle.accessories.length)
    return {ok:false,code:"INVALID_MASTER",error:"Master device dan accessories wajib berisi data."};
  var p=masterPointer_(), current=p?p.version:0;
  var sha=masterHash_(raw);
  if(p&&p.sha===sha) {readPrivateMaster_(p);return {ok:true,masterBundleVersion:current,masterBundleSha:sha,unchanged:true};}
  if (!Number.isSafeInteger(body.expectedMasterBundleVersion) || current !== body.expectedMasterBundleVersion)
    return {ok:false,code:"MASTER_VERSION_CONFLICT",error:"Master telah diperbarui perangkat lain. Muat ulang sebelum upload.",masterBundleVersion:current};
  if(p&&!quarantineManifestPreserved_(readPrivateMaster_(p),bundle,body.allowQuarantineResolution===true))return {ok:false,code:"QUARANTINE_MANIFEST_CONFLICT",error:"Manifest karantina tidak boleh dihapus/diubah tanpa resolusi terverifikasi."};
  var next = current+1;
  // Creating a new file, never mutating or deleting the currently committed file.
  var staged = DriveApp.createFile("DIGICHOICE_MASTER_PRIVATE_"+next+"_"+Utilities.getUuid()+".json",raw,MimeType.PLAIN_TEXT);
  if (!isPrivateMasterFile_(staged))
    throw new Error("File staging tidak privat; master aktif dipertahankan.");
  var stagedRaw=staged.getBlob().getDataAsString("UTF-8");
  if(masterHash_(stagedRaw)!==sha)throw new Error("Verifikasi file staging gagal; master aktif dipertahankan.");
  var pointer={version:next,fileId:staged.getId(),sha:sha,updatedAt:new Date().toISOString(),previous:p?{version:p.version,fileId:p.fileId,sha:p.sha}:null};
  PropertiesService.getScriptProperties().setProperty(MASTER_POINTER_PROPERTY,JSON.stringify(pointer));
  var confirmed=masterPointer_();
  if(!confirmed||confirmed.version!==next||confirmed.sha!==sha)throw new Error("Pointer master belum terkonfirmasi.");
  return {ok:true,masterBundleVersion:next,masterBundleSha:sha};
}
function guardPrivateMasterForPos_(body) {
  var actionReason=String(body.actionReason||"");
  if(actionReason!=="SUBMIT_POS_CART"&&actionReason!=="UPSERT_BATCH"&&actionReason!=="SET_BATCH_STATUS")return null;
  var pointer = masterPointer_();
  // Older catalogs without quarantine remain compatible. A quarantined catalog requires the server's verified pointer for every edit/queue transition (including reverting to Hold).
  if(actionReason!=="SUBMIT_POS_CART"&&body.expectedMasterBundleVersion===undefined){if(!pointer)return null;var master=JSON.parse(readPrivateMaster_(pointer));if(!master.catalogQuarantine)return null;return {ok:false,code:"MASTER_VERSION_CONFLICT",error:"Manifest karantina perlu verifikasi server."};}
  if (!pointer || !Number.isSafeInteger(body.expectedMasterBundleVersion) ||
      pointer.version !== body.expectedMasterBundleVersion)
    return {ok:false,code:"MASTER_VERSION_CONFLICT",error:"Master harga berubah; transaksi belum ditulis."};
  return null;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var lockAcquired = false;

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({
        ok: false,
        code: "EMPTY_BODY",
        error: "Payload request kosong.",
      });
    }

    var body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({
        ok: false,
        code: "INVALID_JSON",
        error: "Payload JSON tidak valid: " + String(parseErr),
      });
    }

    // All POST actions require a configured shared secret: fail closed.
    var expectedSecret = "";
    try {
      expectedSecret =
        PropertiesService.getScriptProperties().getProperty("SYNC_SECRET") || "";
    } catch (propErr) {
      expectedSecret = "";
    }
    if (!expectedSecret || String(body.secret || "") !== expectedSecret) {
      return jsonResponse_({
        ok: false,
        code: "UNAUTHORIZED",
        error: "Secret sinkronisasi tidak cocok.",
      });
    }

    var action = String(body.action || "").trim();

    if (String(body.actionReason||"")==="SUBMIT_POS_CART"&&!expectedSecret) return jsonResponse_({ok:false,code:"UNAUTHORIZED",error:"SYNC_SECRET wajib diatur."});
    // Read-only preview must never hold the shared operational write lock.
    // The exact RAW hash and immutable master version are rechecked at Begin.
    if (action==="rawCatalogStatus") return jsonResponse_(rawStatus_(body));
    if (["rawCatalogBegin","rawCatalogFinalize","rawCatalogRollback"].indexOf(action)!==-1) {
      lock.waitLock(30000);lockAcquired=true;
      return jsonResponse_(action==="rawCatalogBegin"?rawBegin_(body):action==="rawCatalogFinalize"?rawFinalize_(body):rawRollback_(body));
    }
    // Snapshots are immutable private files; publication alone needs the lock.
    if (action === "getMasterBundle") return jsonResponse_(getPrivateMasterResponse_());
    if (action === "publishMasterBundle") {
      lock.waitLock(20000); lockAcquired = true;
      return jsonResponse_(publishPrivateMaster_(body));
    }


    if (action === "getCatalogRows") return jsonResponse_(getCatalogRows_(String(body.key||"")));
    if (action === "getAccessoryAdvantages") return jsonResponse_(getAccessoryAdvantages_());

    if (action === "getStaffDirectory") {
      // Single read of the independent roster; no operational record is changed.
      var roster = configuredOpsSpreadsheet_().getSheetByName(STAFF_DIRECTORY_TAB);
      if (!roster || roster.getLastRow() < 2) return jsonResponse_({ok:false,code:"STAFF_DIRECTORY_MISSING"});
      return jsonResponse_({ok:true, rows:roster.getDataRange().getDisplayValues()});
    }

    if (action === "getOpsMeta") {
      lock.waitLock(20000); lockAcquired = true;
      var ssMeta = configuredOpsSpreadsheet_();
      var splitMeta = readSplitMeta_(ssMeta);
      if (splitMeta) {
        return jsonResponse_({
          ok: true,
          storageFormat: "split_v1",
          empty: false,
          version: splitMeta.version,
          masterRevision: splitMeta.masterRevision,
          updatedAt: splitMeta.updatedAt,
        });
      }

      // Dual-read fallback ke tab lama __DC_SYNC_STATE__
      var metaSheet = ssMeta.getSheetByName(SYNC_STATE_SHEET_NAME);
      if (!metaSheet) {
        return jsonResponse_({
          ok: true,
          storageFormat: "split_v1",
          empty: true,
          version: 0,
          masterRevision: 0,
          updatedAt: "",
        });
      }
      var metaInfo = readSyncStateMetaAndBody_(metaSheet, false);
      return jsonResponse_({
        ok: true,
        storageFormat: metaInfo.version > 0 ? "legacy_blob" : "split_v1",
        legacyFallback: metaInfo.version > 0,
        warning:
          metaInfo.version > 0
            ? "Tab Store_Meta belum dibuat/kosong; membaca metadata dari __DC_SYNC_STATE__."
            : "",
        empty: metaInfo.version === 0,
        version: metaInfo.version,
        masterRevision: metaInfo.masterRevision,
        updatedAt: metaInfo.updatedAt,
      });
    }

    if (action === "getOpsState" || action === "getOpsTables") {
      var knownVersion = Number(body.knownVersion || 0);
      lock.waitLock(20000); lockAcquired = true;
      var ssRead = configuredOpsSpreadsheet_();
      var splitMetaRead = readSplitMeta_(ssRead);

      if (splitMetaRead) {
        if (
          isFinite(knownVersion) &&
          knownVersion > 0 &&
          splitMetaRead.version === knownVersion
        ) {
          return jsonResponse_({
            ok: true,
            storageFormat: "split_v1",
            unchanged: true,
            version: splitMetaRead.version,
            masterRevision: splitMetaRead.masterRevision,
            updatedAt: splitMetaRead.updatedAt,
          });
        }
        var splitRead = readSplitTables_(ssRead);
        return jsonResponse_({
          ok: true,
          storageFormat: "split_v1",
          empty: false,
          version: splitRead.meta.version,
          masterRevision: splitRead.meta.masterRevision,
          updatedAt: splitRead.meta.updatedAt,
          tables: splitRead.tables,
        });
      }

      // Dual-read fallback ke tab lama __DC_SYNC_STATE__
      var readSheet = ssRead.getSheetByName(SYNC_STATE_SHEET_NAME);
      if (!readSheet) {
        return jsonResponse_({
          ok: true,
          storageFormat: "split_v1",
          empty: true,
          version: 0,
          masterRevision: 0,
          updatedAt: "",
        });
      }
      var currentMeta = readSyncStateMetaAndBody_(readSheet, false);
      if (currentMeta.version === 0 || currentMeta.chunkCount === 0) {
        return jsonResponse_({
          ok: true,
          storageFormat: "split_v1",
          empty: true,
          version: 0,
          masterRevision: 0,
          updatedAt: "",
        });
      }
      if (
        isFinite(knownVersion) &&
        knownVersion > 0 &&
        currentMeta.version === knownVersion
      ) {
        return jsonResponse_({
          ok: true,
          storageFormat: "legacy_blob",
          legacyFallback: true,
          warning:
            "Tab Store_Meta belum dibuat/kosong; menggunakan fallback metadata __DC_SYNC_STATE__.",
          unchanged: true,
          version: currentMeta.version,
          masterRevision: currentMeta.masterRevision,
          updatedAt: currentMeta.updatedAt,
        });
      }
      var fullState = readSyncStateMetaAndBody_(readSheet, true);
      return jsonResponse_({
        ok: true,
        storageFormat: "legacy_blob",
        legacyFallback: true,
        warning:
          "Tab split T-05 (Store_Meta / Active_Batches / SOH_Items / Active_Promos) belum dibuat atau kosong; membaca format lama __DC_SYNC_STATE__. Jalankan migrateLegacyStateToSplitTabs() untuk menyelesaikan migrasi.",
        empty: false,
        version: fullState.version,
        masterRevision: fullState.masterRevision,
        updatedAt: fullState.updatedAt,
        stateJson: fullState.stateJson,
      });
    }

    if (action === "patchOpsState") {
      var expectedVer = body.expectedVersion === undefined ? NaN : Number(body.expectedVersion);
      lock.waitLock(20000);
      lockAcquired = true;

      var masterConflict = guardPrivateMasterForPos_(body);
      if (masterConflict) return jsonResponse_(masterConflict);
      var actualPatch = configuredOpsSpreadsheet_();
      var txPatch = beginAtomicOps_(actualPatch);
      var ssPatch = txPatch.workbook;
      var currentSplitMeta = readSplitMeta_(ssPatch);
      var currentVersion = 0;

      if (currentSplitMeta) {
        currentVersion = currentSplitMeta.version;
      } else {
        var legacyProbeSheet = ssPatch.getSheetByName(SYNC_STATE_SHEET_NAME);
        if (legacyProbeSheet) {
          var legacyProbeMeta = readSyncStateMetaAndBody_(legacyProbeSheet, false);
          currentVersion = legacyProbeMeta.version;
        }
      }

      if (!Number.isSafeInteger(expectedVer) || expectedVer < 0) return jsonResponse_({ok:false,code:"INVALID_VERSION",error:"Expected version must be a nonnegative integer."});
      if (currentVersion !== expectedVer) {
        if (currentSplitMeta) {
          var conflictSplit = readSplitTables_(ssPatch);
          return jsonResponse_({
            ok: false,
            conflict: true,
            code: "VERSION_CONFLICT",
            storageFormat: "split_v1",
            version: conflictSplit.meta.version,
            masterRevision: conflictSplit.meta.masterRevision,
            updatedAt: conflictSplit.meta.updatedAt,
            tables: conflictSplit.tables,
          });
        }
        var legacyConflictSheet = ssPatch.getSheetByName(SYNC_STATE_SHEET_NAME);
        var legacyConflict = legacyConflictSheet
          ? readSyncStateMetaAndBody_(legacyConflictSheet, true)
          : { version: 0, masterRevision: 0, updatedAt: "", stateJson: "" };
        return jsonResponse_({
          ok: false,
          conflict: true,
          code: "VERSION_CONFLICT",
          storageFormat: "legacy_blob",
          legacyFallback: true,
          version: legacyConflict.version,
          masterRevision: legacyConflict.masterRevision,
          updatedAt: legacyConflict.updatedAt,
          stateJson: legacyConflict.stateJson,
        });
      }

      if (!currentSplitMeta && currentVersion>0) return jsonResponse_({ok:false,code:"MIGRATION_REQUIRED",error:"Legacy state must be migrated before incremental writes."});
      var metaSheetPatch = getOrCreateStructuredSheet_(ssPatch, TAB_META, HEADER_META);
      var batchesSheetPatch = getOrCreateStructuredSheet_(
        ssPatch,
        TAB_BATCHES,
        HEADER_BATCHES
      );
      var sohSheetPatch = getOrCreateStructuredSheet_(ssPatch, TAB_SOH, HEADER_SOH);
      var promosSheetPatch = getOrCreateStructuredSheet_(
        ssPatch,
        TAB_PROMOS,
        HEADER_PROMOS
      );

      // Pengaman anti hapus SOH tidak sengaja
      if (body.replaceSoh === true) {
        var existingSohCount = Math.max(0, safeGetLastRow_(sohSheetPatch) - 1);
        var incomingSohRows = Array.isArray(body.sohRows) ? body.sohRows : [];
        var isExplicitSohClear =
          body.sohExplicitlyCleared === true ||
          String(body.actionReason || "") === "CLEAR_SOH";
        if (existingSohCount > 0 && incomingSohRows.length === 0 && !isExplicitSohClear) {
          var latestTables = readSplitTables_(ssPatch);
          return jsonResponse_({
            ok: false,
            code: "PROTECTED_SOH_WIPE",
            storageFormat: "split_v1",
            error:
              "Penulisan ditolak: SOH aktif (" +
              existingSohCount +
              " SKU) tidak boleh ditimpa array kosong tanpa sohExplicitlyCleared = true.",
            version: currentVersion,
            tables: latestTables ? latestTables.tables : undefined,
          });
        }
      }

      var nextVer = currentVersion + 1;
      var updatedIso = new Date().toISOString();
      var nextMasterRevPatch = Number(body.masterRevision || 0);

      // 1. Update Active_Batches (replace penuh hanya saat EOD / migrasi awal; selain itu per batch.id)
      if (body.replaceBatches === true) {
        replaceSheetDataRows_(batchesSheetPatch, HEADER_BATCHES, body.batchRows || []);
      } else {
        if (Array.isArray(body.deleteBatchIds) && body.deleteBatchIds.length > 0) {
          deleteRowsByKeys_(batchesSheetPatch, HEADER_BATCHES, body.deleteBatchIds, 0);
        }
        if (Array.isArray(body.upsertBatches) && body.upsertBatches.length > 0) {
          upsertRowsByKey_(batchesSheetPatch, HEADER_BATCHES, body.upsertBatches, 0);
        }
      }

      // 2. Update SOH_Items (replace penuh hanya saat UPLOAD_SOH / CLEAR_SOH; selain itu delta qty per normalizedSku)
      if (body.replaceSoh === true) {
        replaceSheetDataRows_(sohSheetPatch, HEADER_SOH, body.sohRows || []);
      } else if (Array.isArray(body.sohDeltas) && body.sohDeltas.length > 0) {
        applySohDeltaPatches_(sohSheetPatch, body.sohDeltas, updatedIso);
      }

      // 3. Update Active_Promos (rewrite penuh HANYA saat UPLOAD_PROMO / CLEAR_PROMO)
      if (body.replacePromos === true) {
        replaceSheetDataRows_(promosSheetPatch, HEADER_PROMOS, body.promoRows || []);
      } else if (Array.isArray(body.upsertPromos) && body.upsertPromos.length > 0) {
        upsertRowsByKey_(promosSheetPatch, HEADER_PROMOS, body.upsertPromos, 0);
      }

      // 4. Store_Meta is committed atomically together with all operational tabs.
      var incomingMetaRows = Array.isArray(body.metaRows) ? body.metaRows.slice() : [];
      var hasVerRow = false;
      var hasUpdRow = false;
      for (var mr = 0; mr < incomingMetaRows.length; mr++) {
        if (incomingMetaRows[mr] && String(incomingMetaRows[mr][0]) === "version") {
          incomingMetaRows[mr] = ["version", nextVer, updatedIso];
          hasVerRow = true;
        }
        if (incomingMetaRows[mr] && String(incomingMetaRows[mr][0]) === "updatedAt") {
          incomingMetaRows[mr] = ["updatedAt", updatedIso, updatedIso];
          hasUpdRow = true;
        }
      }
      if (!hasVerRow) incomingMetaRows.push(["version", nextVer, updatedIso]);
      if (!hasUpdRow) incomingMetaRows.push(["updatedAt", updatedIso, updatedIso]);
      upsertMetaWithPrefixCleanup_(
        metaSheetPatch,
        incomingMetaRows,
        body.replaceMetaKeys || []
      );

      txPatch.commit();

      return jsonResponse_({
        ok: true,
        storageFormat: "split_v1",
        version: nextVer,
        masterRevision: nextMasterRevPatch,
        updatedAt: updatedIso,
      });
    }

    if (action === "setOpsState") {
      var expectedVersion = body.expectedVersion === undefined ? NaN : Number(body.expectedVersion);
      var rawStateJson =
        typeof body.stateJson === "string"
          ? body.stateJson
          : body.state
          ? JSON.stringify(body.state)
          : "";

      if (!rawStateJson) {
        return jsonResponse_({
          ok: false,
          code: "EMPTY_STATE",
          error: "stateJson tidak boleh kosong.",
        });
      }

      var parsedIncoming;
      try {
        parsedIncoming = JSON.parse(rawStateJson);
      } catch (stateErr) {
        return jsonResponse_({
          ok: false,
          code: "INVALID_STATE_JSON",
          error: "Format stateJson tidak valid.",
        });
      }

      lock.waitLock(20000);
      lockAcquired = true;

      var masterConflictLegacy = guardPrivateMasterForPos_(body);
      if (masterConflictLegacy) return jsonResponse_(masterConflictLegacy);
      var actualWrite = configuredOpsSpreadsheet_();
      if (readSplitMeta_(actualWrite)) return jsonResponse_({ok:false,code:"LEGACY_WRITE_DISABLED",error:"Split state is authoritative. Legacy overwrite refused."});
      var txWrite = beginAtomicOps_(actualWrite);
      var ssWrite = txWrite.workbook;
      var writeSheet = getOrCreateSyncSheet_(ssWrite);
      var existing = readSyncStateMetaAndBody_(writeSheet, false);

      if (!Number.isSafeInteger(expectedVersion)||expectedVersion<0) return jsonResponse_({ok:false,code:"INVALID_VERSION",error:"Expected version must be a nonnegative integer."});
      if (existing.version !== expectedVersion) {
        var latestConflict = readSyncStateMetaAndBody_(writeSheet, true);
        return jsonResponse_({
          ok: false,
          conflict: true,
          code: "VERSION_CONFLICT",
          version: latestConflict.version,
          masterRevision: latestConflict.masterRevision,
          updatedAt: latestConflict.updatedAt,
          stateJson: latestConflict.stateJson,
        });
      }

      if (existing.version > 0 && existing.chunkCount > 0) {
        var existingFull = readSyncStateMetaAndBody_(writeSheet, true);
        var existingObj = null;
        try {
          existingObj = existingFull.stateJson ? JSON.parse(existingFull.stateJson) : null;
        } catch (existingParseErr) {
          existingObj = null;
        }
        var existingSohCount =
          existingObj && Array.isArray(existingObj.sohItems)
            ? existingObj.sohItems.length
            : 0;
        var incomingSohCount = Array.isArray(parsedIncoming.sohItems)
          ? parsedIncoming.sohItems.length
          : 0;
        var isExplicitClear =
          parsedIncoming.sohExplicitlyCleared === true ||
          String(body.actionReason || "") === "CLEAR_SOH";

        if (existingSohCount > 0 && incomingSohCount === 0 && !isExplicitClear) {
          return jsonResponse_({
            ok: false,
            code: "PROTECTED_SOH_WIPE",
            error:
              "Penulisan ditolak: SOH aktif (" +
              existingSohCount +
              " SKU) tidak boleh ditimpa array kosong tanpa sohExplicitlyCleared = true.",
            version: existingFull.version,
            masterRevision: existingFull.masterRevision,
            updatedAt: existingFull.updatedAt,
            stateJson: existingFull.stateJson,
          });
        }
      }

      var nextVersion = existing.version + 1;
      var nextMasterRev = Number(parsedIncoming.masterRevision || 0);
      var updatedAtIso = new Date().toISOString();
      parsedIncoming.version = nextVersion;
      parsedIncoming.updatedAt = updatedAtIso;
      var normalizedJson = JSON.stringify(parsedIncoming);

      var chunks = [];
      for (var offset = 0; offset < normalizedJson.length; offset += SYNC_CHUNK_CHAR_SIZE) {
        chunks.push([normalizedJson.slice(offset, offset + SYNC_CHUNK_CHAR_SIZE)]);
      }

      writeSheet.getRange(1, 1, 1, 4).setValues([
        [nextVersion, nextMasterRev, updatedAtIso, chunks.length],
      ]);

      if (chunks.length > 0) {
        writeSheet.getRange(2, 1, chunks.length, 1).setValues(chunks);
      }

      var prevChunkCount = existing.chunkCount;
      if (prevChunkCount > chunks.length) {
        writeSheet
          .getRange(2 + chunks.length, 1, prevChunkCount - chunks.length, 1)
          .clearContent();
      }

      // Bila 4 tab split sudah diaktifkan di spreadsheet produksi, cerminkan otomatis
      if (ssWrite.getSheetByName(TAB_META)) {
        writeStateObjectToSplitTabs_(ssWrite, parsedIncoming, updatedAtIso);
      }

      txWrite.commit();

      return jsonResponse_({
        ok: true,
        version: nextVersion,
        masterRevision: nextMasterRev,
        updatedAt: updatedAtIso,
      });
    }

    if (action !== "replacePriceList") {
      return jsonResponse_({
        ok: false,
        code: "UNSUPPORTED_ACTION",
        error:
          "Action '" +
          action +
          "' tidak dikenali. Pastikan Code.gs sudah di-deploy ulang ke versi Revisi 15 (T-05).",
      });
    }

    if (String(PropertiesService.getScriptProperties().getProperty("DC_ALLOW_LEGACY_CATALOG_WRITE")||"") !== "1") return jsonResponse_({ok:false,code:"LEGACY_CATALOG_WRITE_DISABLED",error:"Use the atomic private master upload instead."});
    var sheetName = String(body.sheetName || "");
    if (ALLOWED_PRICE_LIST_TABS.indexOf(sheetName) === -1) {
      return jsonResponse_({
        ok: false,
        code: "FORBIDDEN_TAB",
        error:
          "Tab '" +
          sheetName +
          "' tidak diizinkan untuk replace. Hanya 3 tab Price List resmi yang diperbolehkan.",
      });
    }

    var mode = String(body.mode || "replace");
    var startRow = Number(body.startRow || 1);
    var values = Array.isArray(body.rows) ? body.rows : body.values;

    if (!Array.isArray(values) || values.length === 0) {
      return jsonResponse_({
        ok: false,
        code: "EMPTY_VALUES",
        error: "Data baris kosong. Data lama di Master Database dipertahankan.",
      });
    }

    var numRows = values.length;
    var numCols = Array.isArray(values[0]) ? values[0].length : 0;
    if (numCols <= 0) {
      return jsonResponse_({
        ok: false,
        code: "INVALID_COLUMNS",
        error: "Jumlah kolom baris harus > 0.",
      });
    }

    // Pastikan seluruh baris punya jumlah kolom sama persis
    for (var r = 0; r < numRows; r++) {
      if (!Array.isArray(values[r]) || values[r].length !== numCols) {
        return jsonResponse_({
          ok: false,
          code: "COLUMN_MISMATCH",
          error:
            "Jumlah kolom tidak seragam pada baris index " +
            r +
            " (diharapkan " +
            numCols +
            " kolom).",
        });
      }
    }

    if (mode !== "replace" && mode !== "append_at") {
      return jsonResponse_({
        ok: false,
        code: "INVALID_MODE",
        error: "Mode tidak valid: " + mode,
      });
    }

    if (mode === "replace" && startRow !== 1) {
      return jsonResponse_({
        ok: false,
        code: "INVALID_START_ROW",
        error: "Mode replace wajib dimulai dari startRow = 1.",
      });
    }

    if (!isFinite(startRow) || startRow < 1) {
      return jsonResponse_({
        ok: false,
        code: "INVALID_START_ROW",
        error: "startRow tidak valid: " + startRow,
      });
    }

    lock.waitLock(30000);
    lockAcquired = true;

    var ss = configuredCatalogSpreadsheet_();
    var targetSheet = ss.getSheetByName(sheetName);
    if (!targetSheet) {
      return jsonResponse_({
        ok: false,
        code: "TAB_NOT_FOUND",
        error:
          "Tab '" +
          sheetName +
          "' tidak ditemukan di Google Sheets 'Master Database - DigiChoice'.",
      });
    }

    if (mode === "replace") {
      targetSheet.clearContents();
    }

    targetSheet.getRange(startRow, 1, numRows, numCols).setValues(values);
    SpreadsheetApp.flush();

    return jsonResponse_({
      ok: true,
      action: "replacePriceList",
      sheetName: sheetName,
      mode: mode,
      startRow: startRow,
      rowsWritten: numRows,
      colsWritten: numCols,
      chunkIndex: Number(body.chunkIndex || 0),
      totalChunks: Number(body.totalChunks || 1),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      code: "APPS_SCRIPT_EXCEPTION",
      error: err && err.message ? String(err.message) : String(err),
    });
  } finally {
    if (lockAcquired) {
      try {
        lock.releaseLock();
      } catch (releaseErr) {
        // ignore
      }
    }
  }
}

// RAW pricelist transaction, revision 19. Only the three pinned source tabs
// may be overwritten. The separate ops workbook is never a RAW destination.
// Journal preserves old entered values (including formulas), locks competing
// catalog publishers, and resumes an interrupted request by the same token.
var RAW_CATALOG_PENDING="DC_RAW_CATALOG_PENDING_V1";
var RAW_CATALOG_RECEIPT="DC_RAW_CATALOG_RECEIPT_V1";
var RAW_CATALOG_SPEC={
  DEVICES:{raw:"PRICE LIST APPLE DEVICE",rawId:895393787,derived:"1. Master Devices",derivedId:0,cols:21},
  ACCESSORIES:{raw:"PRICE LIST ACCESSORIES",rawId:1965063687,derived:"3. Master Accessories",derivedId:101,cols:16},
  MASTER_VAS:{raw:"PRICELIST VAS",rawId:1480781695,derived:"12. Master VAS",derivedId:1216494634,cols:16}
};
function rawProps_(){return PropertiesService.getScriptProperties();}
function rawPending_(){var v=rawProps_().getProperty(RAW_CATALOG_PENDING);return v?JSON.parse(v):null;}
function rawScope_(body){
  var mode=String(body.mode||""),spec=RAW_CATALOG_SPEC[mode],props=rawProps_();
  if(!Object.prototype.hasOwnProperty.call(RAW_CATALOG_SPEC,mode))throw Error("Mode RAW tidak diizinkan.");
  var id=String(props.getProperty("DC_RAW_CATALOG_SPREADSHEET_ID")||props.getProperty(CATALOG_WORKBOOK_KEY)||"").trim();
  if(!id||id!==String(body.expectedCatalogId||"")||id===String(props.getProperty(OPS_WORKBOOK_KEY)||""))throw Error("Workbook RAW belum dipastikan sama dengan Master Database tujuan. Konfigurasi DC_RAW_CATALOG_SPREADSHEET_ID diperlukan.");
  var ss=SpreadsheetApp.openById(id),raw=ss.getSheetByName(spec.raw),derived=ss.getSheetByName(spec.derived);
  if(!raw||!derived||raw.getSheetId()!==spec.rawId||derived.getSheetId()!==spec.derivedId)throw Error("Identitas tab RAW atau Master tidak cocok. Data lama tetap.");
  return {mode:mode,spec:spec,id:id,ss:ss,raw:raw,derived:derived};
}
function rawCol_(n){var s="";while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
function rawCompact_(matrix){
  var cells=matrix.map(function(row){var a=row.slice();while(a.length&&a[a.length-1]===null)a.pop();return a;});
  while(cells.length&&cells[cells.length-1].length===0)cells.pop();
  var cols=cells.reduce(function(max,row){return Math.max(max,row.length);},0);
  return {rows:cells.length,cols:cols,cells:cells,sha:masterHash_(JSON.stringify(cells))};
}
function rawEntered_(scope,rowsHint,colsHint){
  var rows=Math.max(1,scope.raw.getLastRow(),rowsHint||0),cols=Math.max(1,scope.raw.getLastColumn(),colsHint||0);
  if(rows>10000||cols>50||rows*cols>250000)throw Error("Rentang RAW terlalu besar untuk transaksi aman.");
  var a1="'"+scope.spec.raw.replace(/'/g,"''")+"'!A1:"+rawCol_(cols)+rows;
  var data=Sheets.Spreadsheets.get(scope.id,{ranges:[a1],fields:"sheets(data(rowData(values(userEnteredValue))) )".replace(/\s/g,"")});
  var rowData=(data.sheets&&data.sheets[0]&&data.sheets[0].data&&data.sheets[0].data[0]&&data.sheets[0].data[0].rowData)||[];
  return rawCompact_(rowData.map(function(row){return (row.values||[]).map(function(cell){return cell&&cell.userEnteredValue||null;});}));
}
// The Sheets Values endpoint returns primitive cells, avoiding the very large
// GridData object in Apps Script for ordinary RAW price lists. Formula-like
// cells and unexpected values still require exact userEnteredValue readback.
function rawEnteredFast_(scope,rowsHint,colsHint){
  var rows=Math.max(1,scope.raw.getLastRow(),rowsHint||0),cols=Math.max(1,scope.raw.getLastColumn(),colsHint||0);
  if(rows>10000||cols>50||rows*cols>250000)throw Error("Rentang RAW terlalu besar untuk transaksi aman.");
  var a1="'"+scope.spec.raw.replace(/'/g,"''")+"'!A1:"+rawCol_(cols)+rows;
  var values=Sheets.Spreadsheets.Values.get(scope.id,a1,{valueRenderOption:"FORMULA",dateTimeRenderOption:"SERIAL_NUMBER"}).values||[];
  var ambiguous=false;
  var matrix=values.map(function(row){return row.map(function(v){
    if(v===""||v===null)return null;
    if(typeof v==="number"&&isFinite(v))return {numberValue:v};
    if(typeof v==="boolean")return {boolValue:v};
    if(typeof v==="string"&&v.charAt(0)!=="=")return {stringValue:v};
    // A literal "=..." and an actual formula must never share a digest.
    ambiguous=true;return null;
  });});
  return ambiguous?rawEntered_(scope,rows,cols):rawCompact_(matrix);
}
// Exact snapshot remains required to back up the original RAW. For routine
// readback of a previously verified hash try Values first, and fall back to
// GridData for unusual entered values (including explicitly empty strings).
function rawReadback_(scope,rowsHint,colsHint,expectedSha){
  var fast=rawEnteredFast_(scope,rowsHint,colsHint);
  return fast.sha===expectedSha?fast:rawEntered_(scope,rowsHint,colsHint);
}
function rawNew_(values,mode){
  if(!Array.isArray(values)||values.length<6||values.length>10000||!Array.isArray(values[0])||values[0].length<7||values[0].length>50||values.length*values[0].length>250000)throw Error("Matriks RAW tidak valid.");
  var width=values[0].length;function head(v){return String(v||"").toLowerCase().replace(/[^a-z0-9]/g,"");}
  var h=values[4].map(head);
  var valid=mode==="DEVICES"?h[0]==="infinitearticle"&&h[1]==="saparticle"&&h[2]==="sapdescription"&&h[3]==="category"&&h[5]==="normalprice"&&h[6]==="promotionprice":
    h[0]==="brand"&&h[1]==="saparticle"&&h[2]==="articlemapemall"&&h[3]==="sapdescription"&&(h[4]==="category"||mode==="ACCESSORIES"&&h[4]==="cro")&&h[5]==="referencesrp"&&h[6]==="currentsrpcash"&&h[7]==="repricingcash";
  if(!valid)throw Error("Header baris 5 tidak cocok dengan formula Master.");
  var matrix=values.map(function(row){if(!Array.isArray(row)||row.length!==width)throw Error("Lebar baris RAW berbeda.");return row.map(function(v){
    if(v==="")return null;if(typeof v==="number"&&isFinite(v))return {numberValue:v};
    if(typeof v==="boolean")return {boolValue:v};
    if(typeof v==="string"&&v.length<=50000)return {stringValue:v};
    throw Error("Sel RAW tidak valid.");
  });});
  return rawCompact_(matrix);
}
function rawWrite_(scope,before,after){
  var rows=Math.max(before.rows,after.rows),cols=Math.max(before.cols,after.cols);
  if(!rows||!cols)throw Error("RAW kosong tidak boleh diterapkan.");
  var requests=[],raw=scope.raw;
  if(rows>raw.getMaxRows())requests.push({appendDimension:{sheetId:scope.spec.rawId,dimension:"ROWS",length:rows-raw.getMaxRows()}});
  if(cols>raw.getMaxColumns())requests.push({appendDimension:{sheetId:scope.spec.rawId,dimension:"COLUMNS",length:cols-raw.getMaxColumns()}});
  // ACC multi-tab imports can outgrow the existing 5,000-row derived grid.
  // Extend rows only, in the same atomic request; ARRAYFORMULA ranges are
  // open-ended and no existing cells/formulas or other tabs are overwritten.
  if(scope.mode==="ACCESSORIES"){
    var needed=Math.max(3,after.rows-3),derivedRows=scope.derived.getMaxRows();
    if(needed>derivedRows)requests.push({appendDimension:{sheetId:scope.spec.derivedId,dimension:"ROWS",length:needed-derivedRows}});
  }

  // M238-style direct Values update: dense primitive rows, explicit blank
  // tail, RAW input (no formula inference). A single request replaces the
  // whole occupied range. If grid growth or formula restoration is required,
  // retain the original atomic updateCells path below.
  var requiresExactGrid=after.cells.some(function(row){return row.some(function(v){return v&&(Object.prototype.hasOwnProperty.call(v,"formulaValue")||v.stringValue==="");});});
  if(!requests.length&&!requiresExactGrid){
    var matrix=Array.from({length:rows},function(_,i){return Array.from({length:cols},function(_,j){
      var v=after.cells[i]&&after.cells[i][j];if(!v)return "";
      if(Object.prototype.hasOwnProperty.call(v,"numberValue"))return v.numberValue;
      if(Object.prototype.hasOwnProperty.call(v,"boolValue"))return v.boolValue;
      return v.stringValue||"";
    });});
    if(rawReadback_(scope,before.rows,before.cols,before.sha).sha!==before.sha)throw Error("RAW berubah sebelum penulisan; tidak ditimpa.");
    var range="'"+scope.spec.raw.replace(/'/g,"''")+"'!A1:"+rawCol_(cols)+rows;
    Sheets.Spreadsheets.Values.update({values:matrix,majorDimension:"ROWS"},scope.id,range,{valueInputOption:"RAW"});
    if(rawReadback_(scope,rows,cols,after.sha).sha!==after.sha)throw Error("Readback RAW belum cocok.");
    return;
  }
  // One atomic Sheets API update: omitted cells in range clear obsolete tail.
  // Only userEnteredValue changes, preserving tab identity, formatting, formulas
  // on other tabs, column widths, validations and freeze settings.
  requests.push({updateCells:{range:{sheetId:scope.spec.rawId,startRowIndex:0,endRowIndex:rows,startColumnIndex:0,endColumnIndex:cols},rows:after.cells.map(function(row){return {values:row.map(function(v){return v?{userEnteredValue:v}:{};})};}),fields:"userEnteredValue"}});
  if(JSON.stringify(requests).length>8000000)throw Error("Transaksi RAW melebihi batas aman.");
  if(rawReadback_(scope,before.rows,before.cols,before.sha).sha!==before.sha)throw Error("RAW berubah sebelum penulisan; tidak ditimpa.");
  Sheets.Spreadsheets.batchUpdate({requests:requests},scope.id);
  var observed=rawReadback_(scope,rows,cols,after.sha);
  if(observed.sha!==after.sha)throw Error("Readback RAW belum cocok.");
}
function rawDerived_(scope){
  var rows=scope.derived.getMaxRows();
  if(rows>10000)throw Error("Tab Master turunan melebihi batas aman.");
  var a1="'"+scope.spec.derived.replace(/'/g,"''")+"'!A1:"+rawCol_(scope.spec.cols)+rows;
  var values=Sheets.Spreadsheets.Values.get(scope.id,a1,{valueRenderOption:"UNFORMATTED_VALUE"}).values||[];
  return {rows:values,sha:masterHash_(JSON.stringify(values))};
}
function rawReceipt_(){
  var v=rawProps_().getProperty(RAW_CATALOG_RECEIPT);
  return v?JSON.parse(v):null;
}
// A receipt is authoritative only while the exact current workbook, RAW, formula
// snapshot and private master pointer still match. Never treat merely a file name
// or an old version number as success, and never rewrite from a receipt check.
function rawVerifiedReceipt_(scope,body,p,current){
  var r=rawReceipt_();
  if(!r||r.catalogId!==scope.id||r.mode!==scope.mode||r.fileSha!==String(body.fileSha||"")||
      !p||p.version!==r.version||p.sha!==r.sha||current.sha!==r.rawSha||
      !r.derivedSha||rawDerived_(scope).sha!==r.derivedSha)return null;
  readPrivateMaster_(p);
  return r;
}
function rawRecordReceipt_(scope,pending,p,derivedSha){
  readPrivateMaster_(p);
  var receipt={token:pending.token,fileSha:pending.fileSha,catalogId:scope.id,mode:scope.mode,
    version:p.version,sha:p.sha,rawSha:pending.newSha,derivedSha:derivedSha,confirmedAt:new Date().toISOString()};
  rawProps_().setProperty(RAW_CATALOG_RECEIPT,JSON.stringify(receipt));
  rawProps_().deleteProperty(RAW_CATALOG_PENDING);
  return receipt;
}
function rawStatus_(body){
  var scope=rawScope_(body),p=masterPointer_(),pending=rawPending_();
  if(!p)throw Error("Master website belum diinisialisasi.");
  if(pending&&(pending.catalogId!==scope.id||pending.mode!==scope.mode||pending.fileSha!==String(body.fileSha||"")))return {ok:false,rawCatalogProtocol:2,code:"RAW_TRANSACTION_PENDING",error:"Unggahan RAW sebelumnya belum dikonfirmasi. Pilih file dan kategori yang sama untuk melanjutkan."};
  // Normal preview reads the real tab via the low-overhead Values API.
  // Pending/receipt checks retain exact transaction identities.
  var existingReceipt=rawReceipt_();
  var sameReceipt=existingReceipt&&existingReceipt.catalogId===scope.id&&existingReceipt.mode===scope.mode&&existingReceipt.fileSha===String(body.fileSha||"");
  var current=pending||sameReceipt?rawEntered_(scope,pending&&pending.newRows,pending&&pending.newCols):rawEnteredFast_(scope);
  if(pending&&current.sha!==pending.oldSha&&current.sha!==pending.newSha)return {ok:false,rawCatalogProtocol:2,code:"RAW_EXTERNAL_CHANGE",error:"RAW berubah di luar transaksi. Periksa sebelum melanjutkan; data tidak ditimpa."};
  var receipt=!pending?rawVerifiedReceipt_(scope,body,p,current):null;
  // Reject concurrent journal/pointer transitions instead of returning a mixed
  // baseline. A commit also repeats the exact hash/version check under lock.
  if(JSON.stringify(masterPointer_())!==JSON.stringify(p)||JSON.stringify(rawPending_())!==JSON.stringify(pending))
    return {ok:false,rawCatalogProtocol:2,code:"RAW_STATUS_CHANGED",error:"RAW/Master sedang diperbarui. Cek perubahan kembali; data belum diubah."};
  return {ok:true,rawCatalogProtocol:2,rawSha:pending?pending.oldSha:current.sha,masterBundleVersion:pending?pending.masterVersion:p.version,targetSheet:scope.spec.raw,derivedSheet:scope.spec.derived,oldRows:current.rows,pending:!!pending,token:pending?pending.token:receipt?receipt.token:null,
    ...(receipt?{alreadyCommitted:true,masterBundleSha:receipt.sha,derivedSha:receipt.derivedSha}:{}),
    phase:receipt?"confirmed":pending?(current.sha===pending.newSha?"raw_written":"raw_prepared"):"ready"};
}
function rawBegin_(body){
  var scope=rawScope_(body),p=masterPointer_(),pending=rawPending_(),next=rawNew_(body.values,scope.mode),token=String(body.token||""),fileSha=String(body.fileSha||"");
  if(!/^[a-f0-9]{64}$/i.test(token)||!/^[a-f0-9]{64}$/i.test(fileSha))throw Error("Identitas file RAW tidak valid.");
  var current=rawEntered_(scope,pending&&pending.newRows,pending&&pending.newCols);
  if(!pending){
    var prior=rawVerifiedReceipt_(scope,body,p,current);
    if(prior&&prior.token===token&&prior.rawSha===next.sha)return {ok:true,alreadyCommitted:true,masterBundleVersion:prior.version,masterBundleSha:prior.sha};
  }
  if(pending){
    if(pending.token!==token||pending.catalogId!==scope.id||pending.mode!==scope.mode||pending.fileSha!==fileSha||pending.newSha!==next.sha)throw Error("RAW tertunda berbeda. Tidak ada data yang ditimpa.");
    if(pending.bundleSha&&p&&p.sha===pending.bundleSha&&p.version>=pending.masterVersion&&current.sha===pending.newSha){
      var recoveredDerived=rawDerived_(scope);
      if(pending.derivedSha&&recoveredDerived.sha!==pending.derivedSha)throw Error("Master formula berubah setelah publikasi; status perlu diperiksa.");
      rawRecordReceipt_(scope,pending,p,recoveredDerived.sha);
      return {ok:true,alreadyCommitted:true,masterBundleVersion:p.version,masterBundleSha:p.sha};
    }
    if(!p||p.version!==pending.masterVersion)throw Error("Master website berubah; periksa transaksi RAW tertunda.");
  }else{
    if(!p||p.version!==Number(body.expectedMasterBundleVersion)||current.sha!==body.expectedRawSha)throw Error("Master/RAW berubah sejak preview. Cek ulang.");
    // Backup exact entered values privately before any RAW write.
    var snapshot=JSON.stringify(current),backup=DriveApp.createFile("DIGICHOICE_RAW_BACKUP_"+scope.mode+"_"+Utilities.getUuid()+".json",snapshot,MimeType.PLAIN_TEXT);
    if(!isPrivateMasterFile_(backup)||masterHash_(backup.getBlob().getDataAsString("UTF-8"))!==masterHash_(snapshot))throw Error("Backup RAW privat belum terverifikasi.");
    pending={token:token,fileSha:fileSha,catalogId:scope.id,mode:scope.mode,oldSha:current.sha,newSha:next.sha,masterVersion:p.version,backupId:backup.getId(),oldRows:current.rows,oldCols:current.cols,newRows:next.rows,newCols:next.cols};
    rawProps_().setProperty(RAW_CATALOG_PENDING,JSON.stringify(pending));
  }
  if(current.sha===pending.oldSha&&current.sha!==next.sha)rawWrite_(scope,current,next);
  else if(current.sha!==next.sha)throw Error("RAW berubah di luar transaksi. Tidak ada penggantian otomatis.");
  SpreadsheetApp.flush();
  // The next phase validates calculated values from this exact master tab.
  var derived=rawDerived_(scope);
  // Record observations durably, not an in-request blind retry. Two separate
  // identical calculations are required before automatically rolling back an
  // invalid derived result; a slow formula remains pending for another read.
  pending.observedDerivedCount=pending.observedDerivedSha===derived.sha?Number(pending.observedDerivedCount||0)+1:1;
  pending.observedDerivedSha=derived.sha;
  rawProps_().setProperty(RAW_CATALOG_PENDING,JSON.stringify(pending));
  return {ok:true,token:token,rawSha:next.sha,derivedSha:derived.sha,derivedRows:derived.rows,masterBundleVersion:pending.masterVersion,derivedStableReadCount:pending.observedDerivedCount};
}
function rawFinalize_(body){
  var scope=rawScope_(body),pending=rawPending_(),p=masterPointer_(),token=String(body.token||"");
  if(!pending){
    var prior=rawVerifiedReceipt_(scope,body,p,rawEntered_(scope));
    if(prior&&prior.token===token&&prior.sha===masterHash_(String(body.masterBundleJson||""))&&prior.derivedSha===body.derivedSha)
      return {ok:true,alreadyCommitted:true,masterBundleVersion:prior.version,masterBundleSha:prior.sha};
    throw Error("Transaksi RAW tidak cocok.");
  }
  if(pending.token!==token||pending.mode!==scope.mode||pending.catalogId!==scope.id||pending.fileSha!==String(body.fileSha||""))throw Error("Transaksi RAW tidak cocok.");
  if(rawReadback_(scope,pending.newRows,pending.newCols,pending.newSha).sha!==pending.newSha||rawDerived_(scope).sha!==body.derivedSha)throw Error("RAW atau formula Master berubah sejak pembacaan. Ulangi verifikasi file yang sama.");
  var sha=masterHash_(String(body.masterBundleJson||""));
  if(pending.bundleSha&&pending.bundleSha!==sha)throw Error("Snapshot Master berbeda dari transaksi sebelumnya.");
  pending.bundleSha=sha;pending.derivedSha=body.derivedSha;rawProps_().setProperty(RAW_CATALOG_PENDING,JSON.stringify(pending));
  if(!p||p.version!==pending.masterVersion){
    if(!p||p.sha!==sha)throw Error("Versi Master website berubah. Jangan timpa data.");
  }
  var result=p&&p.sha===sha?{ok:true,masterBundleVersion:p.version,masterBundleSha:p.sha,unchanged:true}:publishPrivateMaster_({masterBundleJson:body.masterBundleJson,expectedMasterBundleVersion:pending.masterVersion},true);
  if(!result.ok||result.masterBundleSha!==sha)return result;
  var confirmed=masterPointer_();if(!confirmed||confirmed.sha!==sha)throw Error("Snapshot Master belum terkonfirmasi.");
  rawRecordReceipt_(scope,pending,confirmed,body.derivedSha);
  return result;
}
function rawRollback_(body){
  var scope=rawScope_(body),pending=rawPending_(),p=masterPointer_();
  if(!pending||pending.token!==body.token||pending.catalogId!==scope.id||pending.mode!==scope.mode||pending.fileSha!==String(body.fileSha||"")||!p||p.version!==pending.masterVersion||pending.bundleSha&&p.sha===pending.bundleSha)throw Error("Rollback otomatis tidak aman.");
  var current=rawEntered_(scope,pending.newRows,pending.newCols);
  if(current.sha!==pending.oldSha&&current.sha!==pending.newSha)throw Error("RAW diedit di luar transaksi; tidak ditimpa.");
  var file=DriveApp.getFileById(pending.backupId);if(!isPrivateMasterFile_(file))throw Error("Backup tidak privat.");
  var backup=JSON.parse(file.getBlob().getDataAsString("UTF-8"));if(backup.sha!==pending.oldSha||masterHash_(JSON.stringify(backup.cells))!==pending.oldSha)throw Error("Checksum backup tidak cocok.");
  if(current.sha!==pending.oldSha)rawWrite_(scope,current,backup);
  rawProps_().deleteProperty(RAW_CATALOG_PENDING);return {ok:true,rolledBack:true};
}
