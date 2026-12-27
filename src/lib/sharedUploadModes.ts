export const UPLOAD_MODES=['ALL_SHEETS','DEVICES','ACCESSORIES','MASTER_VAS','QOALA','PROMO','PROMO_VAS'] as const;
export type SharedUploadMode=typeof UPLOAD_MODES[number];
