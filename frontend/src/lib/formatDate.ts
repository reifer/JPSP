export const SAO_PAULO_TIMEZONE = 'America/Sao_Paulo';

/**
 * Retorna a data atual no formato YYYY-MM-DD no fuso especificado (padrão America/Sao_Paulo),
 * evitando deslocamento para D+1 após 21h BRT quando se usa toISOString().slice(0, 10).
 */
export function todayLocalISO(
  refDate: Date = new Date(),
  timeZone: string = SAO_PAULO_TIMEZONE
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(refDate);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Formata datas puras (DATE / YYYY-MM-DD ou ISO meia-noite UTC) para DD/MM/YYYY
 * sem deslocamento de fuso horário (ex.: evitar D-1 em America/Sao_Paulo UTC-3).
 */
export function formatDateOnlyPtBr(value: string | Date | null | undefined): string {
  if (!value) return '-';

  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const [, yyyy, mm, dd] = match;
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);

  return parsed.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}
