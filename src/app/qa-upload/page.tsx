import {notFound} from "next/navigation";
import SharedUploadHub from "@/components/SharedUploadHub";
export default function Page(){if(process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT!=="preview")notFound();return <SharedUploadHub demo/>;}
