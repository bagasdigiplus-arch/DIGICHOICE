import { NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import type {
  AiConvertedPromoItem,
  AiPromoBatchPayload,
} from "@/lib/aiPromoConverter";

export const dynamic = "force-dynamic";

const AI_PROMO_SYSTEM_INSTRUCTION = `Anda adalah mesin konversi data promo ritel Apple (DIGI CHOICE) yang bertugas mengubah baris Excel promo mentah menjadi data JSON berformat Template Standar Website tanpa melewatkan satu pun baris promo valid.

ATURAN WAJIB:
1. KONVERSI HANYA DATA_ROWS_TO_CONVERT:
   - Gunakan HEADER_AND_BANNER_CONTEXT (kop surat, Effective Date, No. BR, nama kolom tabel) dan CARRY_OVER_PARENT_CONTEXT (baris tepat sebelum batch ini) HANYA sebagai konteks pewarisan dan pemetaan kolom.
   - Jangan menduplikasi baris dari konteks ke dalam output items jika nomor barisnya tidak berada di dalam DATA_ROWS_TO_CONVERT.

2. WARISKAN NILAI MERGED CELLS & BARIS INDUK (ATURAN 3a):
   - Sel kosong ("") pada tabel mentah menandakan sel yang di-merge secara vertikal/horizontal atau baris varian di bawah satu aturan promo.
   - Apabila Kode Promo (No. BR), Nama Promo, Scope, Type, Periode Mulai/Selesai, Required With Device, atau Benefit hanya tertulis di baris paling atas kelompok/merged cell (atau berasal dari banner/carry-over), WAJIB salin dan terapkan nilai tersebut ke seluruh baris SKU varian di bawahnya.
   - Untuk format Bundling Matrix (dua kelompok kolom berdampingan: Produk Utama di kiri dan "Bundling with" di kanan):
     * Jika kiri = Device Apple dan kanan = Aksesoris/Strap/Watch/AirPods: targetSku = SKU di kanan, targetKeyword = Nama/Desc di kanan, requiredWithDevice = daftar SKU device di kiri (pisahkan koma jika satu program berlaku untuk beberapa SKU device), scope = "Accessory" (atau "Device" bila item kanan adalah Apple Watch/Device), promoType = "PWP".
     * Jika kiri = Aksesoris/Strap/AirPods dan kanan = Device Apple: targetSku = SKU di kiri, requiredWithDevice = daftar SKU device di kanan, scope = "Accessory", promoType = "PWP".

3. NORMALISASI SEMUA BENTUK BENEFIT (ATURAN 3b — NOL BARIS VALID TERLEWAT):
   - Diskon nominal uang ("Rp 649.500", "649,500", "IDR 500.000,-", "Potongan 750000"): tipeDiskon = "NOMINAL", nilaiDiskon = angka murni (mis. 649500).
   - Diskon persentase ("20%", "Disc 50%"): tipeDiskon = "PERCENTAGE", nilaiDiskon = angka persentase murni (mis. 20 atau 50), KECUALI jika kolom benefit nominal Rupiah sudah terisi eksplisit maka prioritaskan NOMINAL dengan angka Rupiah-nya.
   - Harga tebus / promo khusus: tipeDiskon = "PROMO_PRICE", nilaiDiskon = harga promo murni.
   - Promo gratis item / hadiah ("FREE CASE", "Gratis", "FREE", "Bonus Item", nominal 0 dengan keterangan Free): tipeDiskon = "FREE_GIFT", nilaiDiskon = 0, dan isi field "keterangan" dengan rincian hadiah/benefit secara jelas (mis. "FREE CASE / Gratis Silicone Case"). JANGAN pernah membuang atau mengabaikan baris promo gratis item.
   - Seragamkan tanggal periode ke format "YYYY-MM-DD" pada periodeMulai dan periodeSelesai. Jika tertulis "Further" / "Further Notice" / tidak ada tanggal akhir, isi periodeSelesai = "".

4. ABAIKAN BARIS NON-DATA (ATURAN 3c):
   - Lewati baris kop surat, judul dokumen, header/sub-header tabel berulang, baris pemisah kosong, baris Total / Grand Total, serta catatan kaki / Syarat & Ketentuan (T&C / Notes) di bawah tabel.
   - Hanya masukkan ke array "issues" jika sebuah baris benar-benar berniat baris promo namun rusak fatal (misal SKU dan nama produk keduanya kosong padahal bukan baris footer/judul).`;

const PROMO_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      description: "Daftar baris promo valid hasil konversi ke Template Standar.",
      items: {
        type: Type.OBJECT,
        properties: {
          kodePromo: {
            type: Type.STRING,
            description: "Kode promo atau No. BR (wariskan dari merged cell/banner jika kosong).",
          },
          namaPromo: {
            type: Type.STRING,
            description: "Nama program promo yang jelas.",
          },
          scope: {
            type: Type.STRING,
            enum: ["Device", "Accessory", "Provider"],
            description: "Lingkup target promo: Device, Accessory, atau Provider.",
          },
          promoType: {
            type: Type.STRING,
            enum: ["PWP", "DISCOUNT", "CASHBACK", "CICILAN_0", "BUNDLE"],
            description: "Skema jenis promo.",
          },
          targetSku: {
            type: Type.STRING,
            description: "Kode SKU / SAP Article produk target promo.",
          },
          targetKeyword: {
            type: Type.STRING,
            description: "Nama produk lengkap atau kata kunci target.",
          },
          tipeDiskon: {
            type: Type.STRING,
            enum: ["NOMINAL", "PERCENTAGE", "PROMO_PRICE", "FREE_GIFT"],
            description: "Tipe potongan/benefit promo.",
          },
          nilaiDiskon: {
            type: Type.NUMBER,
            description: "Angka murni nominal diskon, angka persen (1-100), atau 0 untuk FREE_GIFT.",
          },
          requiredWithDevice: {
            type: Type.STRING,
            description: "SKU device pendamping dipisah koma untuk PWP/Bundling, atau YA / TIDAK.",
          },
          periodeMulai: {
            type: Type.STRING,
            description: "Tanggal mulai format YYYY-MM-DD, atau string kosong jika tidak tercantum.",
          },
          periodeSelesai: {
            type: Type.STRING,
            description: "Tanggal berakhir format YYYY-MM-DD, atau string kosong jika Further Notice.",
          },
          targetLob: {
            type: Type.STRING,
            description: "Kategori LOB (iPhone, iPad, MacBook, Apple Watch, AirPods, Universal, atau kosong).",
          },
          minTransaksi: {
            type: Type.NUMBER,
            description: "Minimal transaksi dalam Rupiah murni (0 jika tidak ada).",
          },
          provider: {
            type: Type.STRING,
            description: "Nama bank atau penyedia cicilan/BNPL jika Scope Provider, selain itu string kosong.",
          },
          keterangan: {
            type: Type.STRING,
            description: "Deskripsi benefit tambahan (wajib jelas untuk FREE_GIFT).",
          },
          sourceRowNumber: {
            type: Type.INTEGER,
            description: "Nomor baris Excel 1-based asal data ini.",
          },
        },
        required: [
          "kodePromo",
          "namaPromo",
          "scope",
          "promoType",
          "targetSku",
          "targetKeyword",
          "tipeDiskon",
          "nilaiDiskon",
          "requiredWithDevice",
          "periodeMulai",
          "periodeSelesai",
          "sourceRowNumber",
        ],
      },
    },
    issues: {
      type: Type.ARRAY,
      description: "Daftar baris data rusak yang tidak bisa diproses (opsional, kosong jika semua valid).",
      items: {
        type: Type.OBJECT,
        properties: {
          rowNumber: { type: Type.INTEGER },
          reason: { type: Type.STRING },
          rawSummary: { type: Type.STRING },
        },
        required: ["rowNumber", "reason"],
      },
    },
  },
  required: ["items", "issues"],
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateBatchWithRetry(
  ai: GoogleGenAI,
  promptText: string,
  maxRetries = 2
) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: promptText,
        config: {
          systemInstruction: AI_PROMO_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: PROMO_RESPONSE_SCHEMA,
          temperature: 0.1,
        },
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        /429|503|500|RESOURCE_EXHAUSTED|UNAVAILABLE|timeout|ECONNRESET/i.test(msg);
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await sleep(800 * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !apiKey.trim()) {
      return NextResponse.json(
        {
          ok: false,
          code: "MISSING_API_KEY",
          error:
            "GEMINI_API_KEY belum terkonfigurasi di server. Pastikan API key sudah disiapkan di panel Settings > Secrets.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      batch?: AiPromoBatchPayload;
    } | null;

    const batch = body?.batch;
    if (!batch || !Array.isArray(batch.dataRows) || batch.dataRows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_BATCH",
          error: "Payload batch Excel tidak valid atau kosong.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    const batchPrompt = JSON.stringify({
      sheetName: batch.sheetName,
      batchProgress: `Batch ${batch.batchIndex} dari ${batch.totalBatches}`,
      mergedCellRanges: batch.mergedRanges,
      HEADER_AND_BANNER_CONTEXT: batch.headerContextRows,
      CARRY_OVER_PARENT_CONTEXT: batch.carryOverRows,
      DATA_ROWS_TO_CONVERT: batch.dataRows,
    });

    const response = await generateBatchWithRetry(ai, batchPrompt);
    const jsonStr = (response.text ?? "{}").trim();

    let parsed: {
      items?: AiConvertedPromoItem[];
      issues?: Array<{ rowNumber: number; reason: string; rawSummary?: string }>;
    };
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: "AI_JSON_PARSE_ERROR",
          error: "Respons JSON dari Gemini AI tidak dapat diparsing. Silakan ulangi konversi.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        items: Array.isArray(parsed.items) ? parsed.items : [],
        issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/ai-promo-convert POST] Error:", err);
    const rawMsg =
      err instanceof Error ? err.message : "Terjadi kesalahan saat memanggil Gemini AI.";
    let friendlyMsg = rawMsg;
    try {
      const parsedErr = JSON.parse(rawMsg);
      if (parsedErr?.error?.message) {
        friendlyMsg = String(parsedErr.error.message);
      }
    } catch {
      // keep rawMsg
    }

    const isInvalidKey = /API_KEY_INVALID|PERMISSION_DENIED|403|API key not valid/i.test(rawMsg);
    const isQuota = /RESOURCE_EXHAUSTED|429/i.test(rawMsg);
    if (isInvalidKey) {
      friendlyMsg =
        "API key Gemini tidak valid atau belum aktif. Silakan periksa GEMINI_API_KEY di panel Settings > Secrets.";
    } else if (isQuota) {
      friendlyMsg =
        "Batas kuota / rate-limit Gemini API tercapai sementara. Tunggu beberapa saat lalu coba lagi.";
    }

    const status = isInvalidKey
      ? 400
      : isQuota
      ? 429
      : /400/i.test(rawMsg)
      ? 400
      : 500;
    return NextResponse.json(
      {
        ok: false,
        code: isInvalidKey ? "API_KEY_INVALID" : "GEMINI_API_ERROR",
        error: friendlyMsg,
      },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
