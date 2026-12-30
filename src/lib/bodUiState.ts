import { getOperationalDateParts } from "./wibTime";
import type {DailyOpsState} from "@/types/ascg";

// An authenticated session's date was calculated in WIB by the server.
// A device with a wrong clock must not reject a confirmed store-wide BOD.
export function bodOperationalDate(sessionDate?: string | null, localNow: Date = new Date()): string {
  return sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(sessionDate)
    ? sessionDate
    : getOperationalDateParts(localNow).dateKey;
}

export function bodResponseConfirmsDate(
  response: {state?:{dailyOps?:Pick<DailyOpsState,"bodCompletedDate">};serverNowIso?:string},
  expectedDate?: string
): boolean {
  const serverMs = response.serverNowIso ? Date.parse(response.serverNowIso) : NaN;
  const serverDate = Number.isFinite(serverMs) ? getOperationalDateParts(new Date(serverMs)).dateKey : undefined;
  const date = bodOperationalDate(expectedDate || serverDate);
  // A response from a different day cannot activate an expired session.
  if (serverDate && serverDate !== date) return false;
  return response.state?.dailyOps?.bodCompletedDate === date;
}

export function isSharedBodLocked(dailyOps: Pick<DailyOpsState,"bodCompletedDate">, sessionDate?:string|null,
  hydrated=false, localNow:Date=new Date()):boolean {
  return !hydrated || dailyOps.bodCompletedDate !== bodOperationalDate(sessionDate,localNow);
}
