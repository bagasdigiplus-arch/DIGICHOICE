import test from "node:test";
import assert from "node:assert/strict";
import {normalizeUploadResult,uploadFailure,UPLOAD_FEEDBACK_TITLE} from "./uploadFeedback";

test("only acknowledged save produces successful upload feedback",()=>{
 assert.equal(normalizeUploadResult(true).status,"saved");
 assert.equal(normalizeUploadResult(false).status,"unconfirmed");
 assert.equal(normalizeUploadResult(undefined).status,"unconfirmed");
 const rejected={status:"rejected" as const,message:"Akses ditolak"};
 assert.deepEqual(normalizeUploadResult(rejected),rejected);
 assert.equal(UPLOAD_FEEDBACK_TITLE.ready,"File terbaca • belum disimpan");
});
test("server rejection is separated from ambiguous outcome or timeout",()=>{
 for(const code of [400,401,403,409,413])assert.equal(uploadFailure(code,"Ditolak").status,"rejected");
 for(const code of [0,200,422,429,500,503,504,undefined]){
  const result=uploadFailure(code,"Status tidak pasti");assert.equal(result.status,"unconfirmed");assert.match(result.message,/Periksa data pusat/);
 }
});
