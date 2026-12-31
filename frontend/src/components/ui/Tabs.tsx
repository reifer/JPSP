import { KeyboardEvent, ReactNode, useId, useRef } from 'react';

export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  badge?: ReactNode;
}

export interface TabsProps<K extends string = string> {
  items: ReadonlyArray<TabItem<K>>;
  activeKey: K;
  onChange: (key: K) => void;
  ariaLabel: string;
  variant?: 'tablist' | 'filter';
  idPrefix?: string;
  className?: string;
  tabClassName?: string;
}

/**
 * Primitiva de abas/filtros unificada (sem bg-slate-900 inconsistente):
 * - variant="tablist": WAI-ARIA role="tablist" + role="tab" com setas/Home/End.
 * - variant="filter": barra de seleção por filtro com aria-pressed.
 */
export function Tabs<K extends string = string>({
  items,
  activeKey,
  onChange,
  ariaLabel,
  variant = 'tablist',
  idPrefix,
  className = '',
  tabClassName = '',
}: TabsProps<K>) {
  const autoId = useId();
  const baseId = idPrefix ?? autoId;
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (variant !== 'tablist' || items.length === 0) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % items.length;
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = items.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const targetItem = items[nextIndex];
      if (targetItem) {
        onChange(targetItem.key);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  }

  return (
    <div
      role={variant === 'tablist' ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      className={`flex gap-2 overflow-x-auto pb-1 ${className}`}
    >
      {items.map((item, index) => {
        const active = item.key === activeKey;
        const tabDomId = `${baseId}-tab-${item.key}`;
        return (
          <button
            key={item.key}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            id={variant === 'tablist' ? tabDomId : undefined}
            type="button"
            role={variant === 'tablist' ? 'tab' : undefined}
            aria-selected={variant === 'tablist' ? active : undefined}
            aria-pressed={variant === 'filter' ? active : undefined}
            tabIndex={variant === 'tablist' ? (active ? 0 : -1) : undefined}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
            className={`min-h-[44px] shrink-0 inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              active
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            } ${tabClassName}`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  id,
  tabId,
  active,
  children,
  className = '',
}: {
  id: string;
  tabId: string;
  active: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      id={id}
      role="tabpanel"
      aria-labelledby={tabId}
      hidden={!active}
      className={className}
    >
      {active ? children : null}
    </div>
  );
}
