export type UploadApplyResult = {status:"saved"|"rejected"|"unconfirmed";message:string};
export type UploadFeedback = UploadApplyResult | {status:"reading"|"ready"|"saving"|"unchanged";message:string};

export function normalizeUploadResult(result:UploadApplyResult|boolean|void):UploadApplyResult {
  if(result&&typeof result==="object") return result;
  if(result===true) return {status:"saved",message:"Server mengonfirmasi data tersimpan."};
  return {status:"unconfirmed",message:"Status simpan belum terkonfirmasi. Muat ulang data pusat dan periksa hasil sebelum mengulangi."};
}

// Only explicit client-side rejection / a definitive 4xx may be called failed.
// A timeout, server error or malformed response can follow a successful commit.
export function uploadFailure(statusCode:number|undefined,message:string):UploadApplyResult {
  const rejected=[400,401,403,404,405,409,413,415].includes(Number(statusCode));
  return rejected
    ? {status:"rejected",message}
    : {status:"unconfirmed",message:message+" Periksa data pusat sebelum mengulangi upload."};
}

export const UPLOAD_FEEDBACK_TITLE:Record<UploadFeedback["status"],string>={
  reading:"Membaca file…",
  ready:"File terbaca • belum disimpan",
  saving:"Menyimpan ke server…",
  saved:"Upload berhasil",
  rejected:"Upload gagal",
  unconfirmed:"Upload belum terkonfirmasi",
  unchanged:"Tidak ada perubahan",
};
