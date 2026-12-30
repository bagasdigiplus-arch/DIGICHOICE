"use client";
import React from "react";
import {CheckCircle2,LoaderCircle,RefreshCw} from "lucide-react";

export type BodFeedback = {kind:"success"|"warning"|"error"|"uncertain";text:string};
export function PosBodControl({locked,busy,feedback,onStart}:{locked:boolean;busy:boolean;feedback:BodFeedback|null;onStart:()=>void}) {
  if(!locked&&feedback?.kind!=="success"&&feedback?.kind!=="warning")return null;
  const pending=locked&&busy;
  const checking=feedback?.kind==="uncertain";
  return <section className="bod-control" aria-label="Begin of Day" data-testid="pos-bod-control">
    {locked&&<button type="button" className="mutedbtn bod-action" data-testid="pos-start-bod" disabled={busy}
      aria-busy={busy} onClick={onStart}>
      {busy?<LoaderCircle className="bod-spinner" aria-hidden="true"/>:checking?<RefreshCw aria-hidden="true"/>:null}
      {busy?(checking?"Mengecek status BOD…":"Memproses BOD…"):checking?"Cek status BOD":"Mulai Hari (BOD)"}
    </button>}
    {pending?<p className="bod-feedback pending" role="status">Menunggu konfirmasi server. Tidak perlu menekan tombol berulang.</p>:
      feedback&&<p className={"bod-feedback "+feedback.kind} role={feedback.kind==="error"||feedback.kind==="uncertain"?"alert":"status"}>
        {feedback.kind==="success"&&<CheckCircle2 aria-hidden="true"/>}{feedback.text}
      </p>}
  </section>;
}
