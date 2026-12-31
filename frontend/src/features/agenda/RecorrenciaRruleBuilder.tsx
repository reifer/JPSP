export type RruleFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type RruleEndMode = 'NEVER' | 'COUNT' | 'UNTIL';

export interface RruleBuilderState {
  freq: RruleFreq;
  interval: number;
  byday: string[];
  endMode: RruleEndMode;
  count: number;
  untilDate: string;
}

const WEEKDAY_OPTIONS = [
  { code: 'SU', short: 'Dom', full: 'Domingo' },
  { code: 'MO', short: 'Seg', full: 'Segunda' },
  { code: 'TU', short: 'Ter', full: 'Terça' },
  { code: 'WE', short: 'Qua', full: 'Quarta' },
  { code: 'TH', short: 'Qui', full: 'Quinta' },
  { code: 'FR', short: 'Sex', full: 'Sexta' },
  { code: 'SA', short: 'Sáb', full: 'Sábado' },
] as const;

const WEEKDAY_FULL_MAP: Record<string, string> = Object.fromEntries(
  WEEKDAY_OPTIONS.map((w) => [w.code, w.full])
);

export function createDefaultRruleState(): RruleBuilderState {
  return {
    freq: 'WEEKLY',
    interval: 1,
    byday: ['SA'],
    endMode: 'NEVER',
    count: 4,
    untilDate: '',
  };
}

export function buildRruleString(state: RruleBuilderState): string {
  const parts: string[] = [`FREQ=${state.freq}`];
  const interval = Math.max(1, Math.min(52, Math.floor(state.interval || 1)));
  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }
  if (state.freq === 'WEEKLY' && state.byday.length > 0) {
    const ordered = WEEKDAY_OPTIONS.map((w) => w.code).filter((code) =>
      state.byday.includes(code)
    );
    if (ordered.length > 0) {
      parts.push(`BYDAY=${ordered.join(',')}`);
    }
  }
  if (state.endMode === 'COUNT') {
    const count = Math.max(1, Math.min(365, Math.floor(state.count || 1)));
    parts.push(`COUNT=${count}`);
  } else if (state.endMode === 'UNTIL' && /^\d{4}-\d{2}-\d{2}$/.test(state.untilDate)) {
    const compact = state.untilDate.replace(/-/g, '');
    parts.push(`UNTIL=${compact}T235959Z`);
  }
  return parts.join(';');
}

export function parseRruleToBuilderState(rrule: string | null | undefined): RruleBuilderState {
  const base = createDefaultRruleState();
  if (!rrule || !rrule.trim()) return base;

  const clean = rrule.trim().replace(/^RRULE:/i, '');
  const tokens = clean.split(';');
  const map = new Map<string, string>();
  for (const token of tokens) {
    const [k, v] = token.split('=');
    if (k && v) {
      map.set(k.trim().toUpperCase(), v.trim().toUpperCase());
    }
  }

  const freqRaw = map.get('FREQ');
  const freq: RruleFreq =
    freqRaw === 'DAILY' || freqRaw === 'WEEKLY' || freqRaw === 'MONTHLY'
      ? freqRaw
      : 'WEEKLY';

  const intervalRaw = Number(map.get('INTERVAL') ?? 1);
  const interval = Number.isFinite(intervalRaw) && intervalRaw >= 1 ? intervalRaw : 1;

  const bydayRaw = map.get('BYDAY');
  const byday = bydayRaw
    ? bydayRaw
        .split(',')
        .map((d) => d.trim())
        .filter((d) => d in WEEKDAY_FULL_MAP)
    : freq === 'WEEKLY'
    ? ['SA']
    : [];

  let endMode: RruleEndMode = 'NEVER';
  let count = 4;
  let untilDate = '';

  if (map.has('COUNT')) {
    const parsedCount = Number(map.get('COUNT'));
    if (Number.isFinite(parsedCount) && parsedCount >= 1) {
      endMode = 'COUNT';
      count = parsedCount;
    }
  } else if (map.has('UNTIL')) {
    const rawUntil = map.get('UNTIL') ?? '';
    const match = rawUntil.match(/^(\d{4})(\d{2})(\d{2})/);
    if (match) {
      endMode = 'UNTIL';
      untilDate = `${match[1]}-${match[2]}-${match[3]}`;
    }
  }

  return { freq, interval, byday, endMode, count, untilDate };
}

export function describeRrulePtBr(rrule: string | null | undefined): string {
  if (!rrule || !rrule.trim()) return 'Sem recorrência';
  const parsed = parseRruleToBuilderState(rrule);

  const unitLabel =
    parsed.freq === 'DAILY'
      ? parsed.interval === 1
        ? 'diariamente'
        : `a cada ${parsed.interval} dias`
      : parsed.freq === 'MONTHLY'
      ? parsed.interval === 1
        ? 'mensalmente'
        : `a cada ${parsed.interval} meses`
      : parsed.interval === 1
      ? 'semanalmente'
      : `a cada ${parsed.interval} semanas`;

  const daysText =
    parsed.freq === 'WEEKLY' && parsed.byday.length > 0
      ? ` (${parsed.byday.map((d) => WEEKDAY_FULL_MAP[d] ?? d).join(', ')})`
      : '';

  let endText = '';
  if (parsed.endMode === 'COUNT') {
    endText = `, por ${parsed.count} ${parsed.count === 1 ? 'ocorrência' : 'ocorrências'}`;
  } else if (parsed.endMode === 'UNTIL' && parsed.untilDate) {
    const [y, m, d] = parsed.untilDate.split('-');
    endText = `, até ${d}/${m}/${y}`;
  }

  return `Repete ${unitLabel}${daysText}${endText}`;
}

export function RecorrenciaRruleBuilder({
  idPrefix = 'rrule',
  state,
  onChange,
}: {
  idPrefix?: string;
  state: RruleBuilderState;
  onChange: (next: RruleBuilderState) => void;
}) {
  const toggleDay = (code: string) => {
    const exists = state.byday.includes(code);
    const nextDays = exists
      ? state.byday.filter((d) => d !== code)
      : [...state.byday, code];
    onChange({ ...state, byday: nextDays });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor={`${idPrefix}-freq`}
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Frequência
          </label>
          <select
            id={`${idPrefix}-freq`}
            value={state.freq}
            onChange={(e) => onChange({ ...state, freq: e.target.value as RruleFreq })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="DAILY">Diariamente</option>
            <option value="WEEKLY">Semanalmente</option>
            <option value="MONTHLY">Mensalmente</option>
          </select>
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-interval`}
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Repetir a cada
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${idPrefix}-interval`}
              type="number"
              min={1}
              max={52}
              value={state.interval}
              onChange={(e) =>
                onChange({ ...state, interval: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-20 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
            <span className="text-xs text-slate-600">
              {state.freq === 'DAILY'
                ? 'dia(s)'
                : state.freq === 'MONTHLY'
                ? 'mês(es)'
                : 'semana(s)'}
            </span>
          </div>
        </div>
      </div>

      {state.freq === 'WEEKLY' && (
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700">Dias da semana</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana da recorrência">
            {WEEKDAY_OPTIONS.map((w) => {
              const selected = state.byday.includes(w.code);
              return (
                <button
                  key={w.code}
                  type="button"
                  aria-pressed={selected}
                  aria-label={w.full}
                  onClick={() => toggleDay(w.code)}
                  className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-medium transition ${
                    selected
                      ? 'bg-primary text-white border-primary'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {w.short}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
        <div>
          <label
            htmlFor={`${idPrefix}-end-mode`}
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Término da repetição
          </label>
          <select
            id={`${idPrefix}-end-mode`}
            value={state.endMode}
            onChange={(e) => onChange({ ...state, endMode: e.target.value as RruleEndMode })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="NEVER">Sem data final</option>
            <option value="COUNT">Após N ocorrências</option>
            <option value="UNTIL">Até uma data</option>
          </select>
        </div>

        {state.endMode === 'COUNT' && (
          <div>
            <label
              htmlFor={`${idPrefix}-count`}
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Quantidade de ocorrências
            </label>
            <input
              id={`${idPrefix}-count`}
              type="number"
              min={1}
              max={365}
              value={state.count}
              onChange={(e) =>
                onChange({ ...state, count: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
        )}

        {state.endMode === 'UNTIL' && (
          <div>
            <label
              htmlFor={`${idPrefix}-until`}
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Repetir até
            </label>
            <input
              id={`${idPrefix}-until`}
              type="date"
              value={state.untilDate}
              onChange={(e) => onChange({ ...state, untilDate: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
        )}
      </div>

      <p className="text-xs text-slate-600 font-medium" data-testid={`${idPrefix}-summary`}>
        {describeRrulePtBr(buildRruleString(state))}
      </p>
    </div>
  );
}
