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
