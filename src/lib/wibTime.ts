export const STORE_TIMEZONE = "Asia/Jakarta";

const DAYS_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
];

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const WEEKDAY_IDX_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface OperationalDateParts {
  dateKey: string;
  dayName: string;
  dateLabel: string;
  timeLabel: string;
  hour: number;
  minute: number;
  year: number;
  monthIndex: number;
  dayOfMonth: number;
}

function buildOperationalDateParts(params: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayIdx: number;
}): OperationalDateParts {
  const { year, month, day, minute, dayIdx } = params;
  const hour = params.hour === 24 ? 0 : params.hour;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const hh = String(hour).padStart(2, "0");
  const minStr = String(minute).padStart(2, "0");

  return {
    dateKey: `${year}-${mm}-${dd}`,
    dayName: DAYS_ID[dayIdx] || "Hari",
    dateLabel: `${dd} ${MONTHS_ID[month - 1] || ""} ${year}`,
    timeLabel: `${hh}:${minStr} WIB`,
    hour,
    minute,
    year,
    monthIndex: month - 1,
    dayOfMonth: day,
  };
}

/**
 * Deterministic UTC+7 fallback for Asia/Jakarta (no DST).
 * Used if Intl.DateTimeFormat throws or returns incomplete timezone parts.
 */
export function getWibDatePartsFallback(
  now: Date = new Date()
): OperationalDateParts {
  const safeMs = Number.isFinite(now?.getTime?.()) ? now.getTime() : Date.now();
  const shifted = new Date(safeMs + WIB_OFFSET_MS);
  return buildOperationalDateParts({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    dayIdx: shifted.getUTCDay(),
  });
}

export function getOperationalDateParts(
  now: Date = new Date(),
  timeZone: string = STORE_TIMEZONE
): OperationalDateParts {
  const safeNow =
    now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      weekday: "short",
    });

    const parts = formatter.formatToParts(safeNow);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";

    const yearRaw = get("year");
    const monthRaw = get("month");
    const dayRaw = get("day");
    const hourRaw = get("hour");
    const minuteRaw = get("minute");

    const year = yearRaw ? Number(yearRaw) : NaN;
    const month = monthRaw ? Number(monthRaw) : NaN;
    const day = dayRaw ? Number(dayRaw) : NaN;
    const hour = hourRaw ? Number(hourRaw) : 0;
    const minute = minuteRaw ? Number(minuteRaw) : 0;

    if (
      !Number.isFinite(year) ||
      !Number.isFinite(month) ||
      !Number.isFinite(day) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      !Number.isFinite(hour) ||
      !Number.isFinite(minute)
    ) {
      return getWibDatePartsFallback(safeNow);
    }

    const weekdayShort = get("weekday");
    const dayIdx =
      WEEKDAY_IDX_MAP[weekdayShort] ??
      new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();

    return buildOperationalDateParts({
      year,
      month,
      day,
      hour,
      minute,
      dayIdx,
    });
  } catch {
    return getWibDatePartsFallback(safeNow);
  }
}
