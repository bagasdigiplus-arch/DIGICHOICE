"use client";
import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {Download} from "lucide-react";
type InstallEvent=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
const Context=createContext<{installed:boolean;canPrompt:boolean;isIos:boolean;install:()=>Promise<void>}>({installed:true,canPrompt:false,isIos:false,install:async()=>{}});
export function PwaProvider({children}:{children:ReactNode}){
  const [installed,setInstalled]=useState(true);
  const [isIos,setIsIos]=useState(false);
  const [installEvent,setInstallEvent]=useState<InstallEvent|null>(null);
  useEffect(()=>{
    const media=window.matchMedia("(display-mode: standalone)");
    const refresh=()=>setInstalled(media.matches||Boolean((navigator as Navigator&{standalone?:boolean}).standalone));
    refresh();
    setIsIos(/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1));
    const before=(event:Event)=>{event.preventDefault();setInstallEvent(event as InstallEvent);};
    const after=()=>{setInstalled(true);setInstallEvent(null);};
    window.addEventListener("beforeinstallprompt",before);
    window.addEventListener("appinstalled",after);
    media.addEventListener?.("change",refresh);
    if("serviceWorker" in navigator&&window.isSecureContext)navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(()=>{});
    return ()=>{window.removeEventListener("beforeinstallprompt",before);window.removeEventListener("appinstalled",after);media.removeEventListener?.("change",refresh);};
  },[]);
  const install=async()=>{if(!installEvent)return;try{await installEvent.prompt();const choice=await installEvent.userChoice;if(choice.outcome==="accepted")setInstalled(true);}finally{setInstallEvent(null);}};
  return <Context.Provider value={{installed,canPrompt:Boolean(installEvent),isIos,install}}>{children}</Context.Provider>;
}
export function InstallDigiChoice({className=""}:{className?:string}){
  const {installed,canPrompt,isIos,install}=useContext(Context);
  const [help,setHelp]=useState(false);
  if(installed)return null;
  return <div className="w-full"><button type="button" className={className||"min-h-11 w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700"} onClick={()=>{if(canPrompt)void install().catch(()=>setHelp(true));else setHelp(v=>!v);}} aria-expanded={canPrompt?undefined:help}><Download size={16}/> Install DigiChoice</button>{help&&<p role="status" className="mt-2 rounded-lg bg-blue-50 p-3 text-xs leading-relaxed text-slate-700">{isIos?"Buka di Safari, tekan Bagikan (Share), pilih Tambahkan ke Layar Utama (Add to Home Screen), lalu Tambah.":"Buka di Chrome atau browser yang mendukung PWA, pilih menu ⋮, lalu Install aplikasi atau Tambahkan ke layar utama."} Internet tetap diperlukan untuk transaksi.</p>}</div>;
}
