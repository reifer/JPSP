export const SAO_PAULO_TIMEZONE = 'America/Sao_Paulo';

export function getDatePartsInSaoPaulo(refDate: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  isoDate: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(refDate);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const yearStr = get('year');
  const monthStr = get('month');
  const dayStr = get('day');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hourRaw = Number(get('hour'));
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const isoDate = `${yearStr}-${monthStr}-${dayStr}`;

  return { year, month, day, hour, isoDate };
}

export function todaySaoPauloISO(refDate: Date = new Date()): string {
  return getDatePartsInSaoPaulo(refDate).isoDate;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = String(isoDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    throw new Error(`Data ISO inválida para deslocamento: ${isoDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return shifted.toISOString().slice(0, 10);
}

export function toDateOnlyISO(value: Date | string): string {
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return `${match[1]}-${match[2]}-${match[3]}`;
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return todaySaoPauloISO(parsed);
    }
    return value;
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}
