/**
 * DIGI CHOICE — Google Apps Script Backend Sync (Revisi 14)
 * Spreadsheet target: "Master Database - DigiChoice"
 *
 * Mendukung:
 * 1. replacePriceList (upload Excel replace Price List 3 tab resmi)
 * 2. getOpsMeta, getOpsState, setOpsState (sinkronisasi multi-device via tab tersembunyi __DC_SYNC_STATE__, tanpa Redis/KV)
 *
 * Cara Pasang / Update di Google Sheets:
 * 1. Buka Google Sheets "Master Database - DigiChoice"
 * 2. Klik Extensions -> Apps Script
 * 3. Ganti / tempel seluruh kode di bawah ini ke file Code.gs lalu Save (Ctrl+S)
 * 4. (Opsional) Project Settings -> Script Properties -> tambah SYNC_SECRET jika memakai secret bersama
 * 5. Klik Deploy -> Manage deployments -> klik ikon pensil (Edit) -> Version: "New version" -> Deploy
 *    (Pastikan Execute as: "Me" dan Who has access: "Anyone")
 * 6. Salin URL Web App (/exec) ke environment variable server: GOOGLE_APPS_SCRIPT_URL
 */

var ALLOWED_PRICE_LIST_TABS = [
  "PRICE LIST APPLE DEVICE",
  "PRICE LIST ACCESSORIES",
  "PRICELIST VAS",
];

var SYNC_STATE_SHEET_NAME = "__DC_SYNC_STATE__";
var SYNC_CHUNK_CHAR_SIZE = 45000; // Di bawah batas 50.000 karakter per sel Google Sheets

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSyncSheet_(ss) {
  var sheet = ss.getSheetByName(SYNC_STATE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SYNC_STATE_SHEET_NAME);
    try {
      sheet.hideSheet();
    } catch (hideErr) {
      // ignore if sheet cannot be hidden
    }
    sheet.getRange(1, 1, 1, 4).setValues([[0, 0, "", 0]]);
  }
  return sheet;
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

function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var availableTabs = ALLOWED_PRICE_LIST_TABS.filter(function (name) {
    return Boolean(ss.getSheetByName(name));
  });

  return jsonResponse_({
    ok: true,
    service: "DigiChoice Master Database Sync",
    version: "revisi-14",
    allowedTabs: ALLOWED_PRICE_LIST_TABS,
    availableTabs: availableTabs,
    hasSyncSheet: Boolean(ss.getSheetByName(SYNC_STATE_SHEET_NAME)),
    timestamp: new Date().toISOString(),
  });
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

    // Validasi optional shared secret bila dikonfigurasi pada Script Properties (SYNC_SECRET)
    var expectedSecret = "";
    try {
      expectedSecret =
        PropertiesService.getScriptProperties().getProperty("SYNC_SECRET") || "";
    } catch (propErr) {
      expectedSecret = "";
    }
    if (expectedSecret && String(body.secret || "") !== expectedSecret) {
      return jsonResponse_({
        ok: false,
        code: "UNAUTHORIZED",
        error: "Secret sinkronisasi tidak cocok.",
      });
    }

    var action = String(body.action || "").trim();

    if (action === "getOpsMeta") {
      var ssMeta = SpreadsheetApp.getActiveSpreadsheet();
      var metaSheet = ssMeta.getSheetByName(SYNC_STATE_SHEET_NAME);
      if (!metaSheet) {
        return jsonResponse_({
          ok: true,
          empty: true,
          version: 0,
          masterRevision: 0,
          updatedAt: "",
        });
      }
      var metaInfo = readSyncStateMetaAndBody_(metaSheet, false);
      return jsonResponse_({
        ok: true,
        empty: metaInfo.version === 0,
        version: metaInfo.version,
        masterRevision: metaInfo.masterRevision,
        updatedAt: metaInfo.updatedAt,
      });
    }

    if (action === "getOpsState") {
      var knownVersion = Number(body.knownVersion || 0);
      var ssRead = SpreadsheetApp.getActiveSpreadsheet();
      var readSheet = ssRead.getSheetByName(SYNC_STATE_SHEET_NAME);
      if (!readSheet) {
        return jsonResponse_({
          ok: true,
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
          unchanged: true,
          version: currentMeta.version,
          masterRevision: currentMeta.masterRevision,
          updatedAt: currentMeta.updatedAt,
        });
      }
      var fullState = readSyncStateMetaAndBody_(readSheet, true);
      return jsonResponse_({
        ok: true,
        empty: false,
        version: fullState.version,
        masterRevision: fullState.masterRevision,
        updatedAt: fullState.updatedAt,
        stateJson: fullState.stateJson,
      });
    }

    if (action === "setOpsState") {
      var expectedVersion = Number(body.expectedVersion || 0);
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

      var ssWrite = SpreadsheetApp.getActiveSpreadsheet();
      var writeSheet = getOrCreateSyncSheet_(ssWrite);
      var existing = readSyncStateMetaAndBody_(writeSheet, false);

      if (
        isFinite(expectedVersion) &&
        expectedVersion >= 0 &&
        existing.version !== expectedVersion
      ) {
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

      SpreadsheetApp.flush();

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
          "' tidak dikenali. Pastikan Code.gs sudah di-deploy ulang ke versi Revisi 14.",
      });
    }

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

    var ss = SpreadsheetApp.getActiveSpreadsheet();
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
