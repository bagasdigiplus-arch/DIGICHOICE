import crypto from 'node:crypto';
import type {ActivePromoRule} from '@/types/ascg';
export const hashUpload=(value:unknown)=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function promoUploadFingerprint(promos:ActivePromoRule[]){return hashUpload(promos);}

export function sharedUploadPlanDigest(mode:string,masterVersion:number,promoHash:string|null,plan:unknown){return hashUpload({mode,masterVersion,promoHash,plan});}
