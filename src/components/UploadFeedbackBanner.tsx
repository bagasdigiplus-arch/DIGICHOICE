"use client";
import {AlertCircle,CheckCircle2,Clock,FileSpreadsheet,RefreshCw} from "lucide-react";
import {UPLOAD_FEEDBACK_TITLE,type UploadFeedback} from "@/lib/uploadFeedback";

export default function UploadFeedbackBanner({feedback,fileName}:{feedback:UploadFeedback;fileName?:string}) {
  const saving=feedback.status==="saving"||feedback.status==="reading";
  const problem=feedback.status==="rejected";
  const uncertain=feedback.status==="unconfirmed";
  const success=feedback.status==="saved";
  const Icon=saving?RefreshCw:success?CheckCircle2:problem?AlertCircle:uncertain?Clock:FileSpreadsheet;
  const tone=success?"border-emerald-200 bg-emerald-50 text-emerald-900":problem?"border-red-200 bg-red-50 text-red-900":uncertain?"border-amber-200 bg-amber-50 text-amber-900":"border-blue-200 bg-blue-50 text-blue-900";
  return <div data-testid="upload-feedback" data-status={feedback.status} role={problem||uncertain?"alert":"status"} aria-live={problem||uncertain?"assertive":"polite"} className={`flex w-full items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${tone}`}>
    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${saving?"animate-spin":""}`}/>
    <div className="min-w-0 flex-1"><strong className="block text-sm">{UPLOAD_FEEDBACK_TITLE[feedback.status]}</strong>{fileName&&<p className="truncate font-medium" title={fileName}>{fileName}</p>}<p className="mt-0.5 break-words">{feedback.message}</p></div>
  </div>;
}
