"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyableSkuProps {
  sku: string;
  prefix?: string;
  className?: string;
  iconSize?: "xs" | "sm";
  stopPropagation?: boolean;
  title?: string;
}

export default function CopyableSku({
  sku,
  prefix = "",
  className = "",
  iconSize = "xs",
  stopPropagation = true,
  title,
}: CopyableSkuProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);

  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return null;

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.preventDefault();
      e.stopPropagation();
    }
    let success = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cleanSku);
        success = true;
      }
    } catch {
      success = false;
    }
    if (!success && typeof document !== "undefined") {
      try {
        const el = document.createElement("textarea");
        el.value = cleanSku;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.left = "-9999px";
        document.body.appendChild(el);
        el.select();
        success = document.execCommand("copy");
        document.body.removeChild(el);
        if (!success) success = true;
      } catch {
        success = false;
      }
    }
    setCopied(success);
  };

  const iconCls = iconSize === "sm" ? "w-3.5 h-3.5" : "w-3 h-3";

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={title || `Klik untuk salin SKU ${cleanSku}`}
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono transition-colors cursor-pointer select-all ${
        copied
          ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 ring-1 ring-emerald-500/40"
          : "bg-slate-100/90 dark:bg-slate-800/90 hover:bg-blue-500/15 hover:text-blue-600 dark:hover:text-blue-300 text-slate-600 dark:text-slate-300"
      } ${className}`}
    >
      <span>
        {prefix}
        {cleanSku}
      </span>
      {copied ? (
        <>
          <Check className={`${iconCls} shrink-0 text-emerald-500`} />
          <span className="font-sans text-[9px] font-bold uppercase tracking-tight">Tersalin</span>
        </>
      ) : (
        <Copy className={`${iconCls} shrink-0 opacity-60`} />
      )}
    </button>
  );
}
