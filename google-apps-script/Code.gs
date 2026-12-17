/**
 * DIGI CHOICE — Google Apps Script Backend Sync (Revisi 12)
 * Spreadsheet target: "Master Database - DigiChoice"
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

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var availableTabs = ALLOWED_PRICE_LIST_TABS.filter(function (name) {
    return Boolean(ss.getSheetByName(name));
  });

  return jsonResponse_({
    ok: true,
    service: "DigiChoice Master Database Sync",
    version: "revisi-12",
    allowedTabs: ALLOWED_PRICE_LIST_TABS,
    availableTabs: availableTabs,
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
    if (action !== "replacePriceList") {
      return jsonResponse_({
        ok: false,
        code: "UNSUPPORTED_ACTION",
        error:
          "Action '" +
          action +
          "' tidak dikenali. Pastikan Code.gs sudah di-deploy ulang ke versi Revisi 12.",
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
      // Gunakan clearContents() (BUKAN clear() atau deleteSheet) agar format & referensi rumus tab turunan aman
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
