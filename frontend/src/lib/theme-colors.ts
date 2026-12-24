export const DEFAULT_PRIMARY_HEX = '#1E3A8A';
export const DEFAULT_PRIMARY_RGB = '30 58 138';
export const ON_PRIMARY_LIGHT = '#FFFFFF' as const;
export const ON_PRIMARY_DARK = '#0F172A' as const;
export const WCAG_AA_MIN_CONTRAST = 4.5;

export type OnPrimaryHex = typeof ON_PRIMARY_LIGHT | typeof ON_PRIMARY_DARK;

export interface PrimaryColorContrastEvaluation {
  hex: string;
  rgbChannels: string;
  onPrimary: OnPrimaryHex;
  accessibleTextHex: string;
  accessibleTextRgbChannels: string;
  contrastOnWhite: number;
  contrastWithOnPrimary: number;
  meetsAAOnWhite: boolean;
  meetsAAButton: boolean;
}

export function normalizeHexColor(
  input: string | null | undefined,
  fallback = DEFAULT_PRIMARY_HEX
): string {
  if (!input || typeof input !== 'string') {
    return fallback;
  }
  const trimmed = input.trim();
  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (/^[0-9A-Fa-f]{3}$/.test(raw)) {
    const expanded = raw
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  if (/^[0-9A-Fa-f]{6}$/.test(raw)) {
    return `#${raw.toUpperCase()}`;
  }
  return fallback;
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex);
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgbChannels(hex: string): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `${r} ${g} ${b}`;
}

function linearizeSrgbChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex);
  return (
    0.2126 * linearizeSrgbChannel(r) +
    0.7152 * linearizeSrgbChannel(g) +
    0.0722 * linearizeSrgbChannel(b)
  );
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function resolveOnPrimaryColor(primaryHex: string): OnPrimaryHex {
  const normalized = normalizeHexColor(primaryHex);
  const contrastWhite = getContrastRatio(ON_PRIMARY_LIGHT, normalized);
  const contrastDark = getContrastRatio(ON_PRIMARY_DARK, normalized);
  if (contrastWhite >= WCAG_AA_MIN_CONTRAST || contrastWhite >= contrastDark) {
    return ON_PRIMARY_LIGHT;
  }
  return ON_PRIMARY_DARK;
}

export function ensureAccessibleTextOnWhite(
  primaryHex: string,
  minRatio = WCAG_AA_MIN_CONTRAST
): string {
  const normalized = normalizeHexColor(primaryHex);
  if (getContrastRatio(normalized, ON_PRIMARY_LIGHT) >= minRatio) {
    return normalized;
  }

  const [r, g, b] = hexToRgbTuple(normalized);
  let low = 0;
  let high = 1;
  let bestHex: string = ON_PRIMARY_DARK;

  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const candidate = rgbTupleToHex(r * mid, g * mid, b * mid);
    if (getContrastRatio(candidate, ON_PRIMARY_LIGHT) >= minRatio) {
      bestHex = candidate;
      low = mid;
    } else {
      high = mid;
    }
  }

  return bestHex;
}

export function evaluatePrimaryColorContrast(
  primaryHex: string | null | undefined
): PrimaryColorContrastEvaluation {
  const hex = normalizeHexColor(primaryHex);
  const rgbChannels = hexToRgbChannels(hex);
  const onPrimary = resolveOnPrimaryColor(hex);
  const accessibleTextHex = ensureAccessibleTextOnWhite(hex);
  const accessibleTextRgbChannels = hexToRgbChannels(accessibleTextHex);
  const contrastOnWhite = getContrastRatio(hex, ON_PRIMARY_LIGHT);
  const contrastWithOnPrimary = getContrastRatio(hex, onPrimary);

  return {
    hex,
    rgbChannels,
    onPrimary,
    accessibleTextHex,
    accessibleTextRgbChannels,
    contrastOnWhite,
    contrastWithOnPrimary,
    meetsAAOnWhite: contrastOnWhite >= WCAG_AA_MIN_CONTRAST,
    meetsAAButton: contrastWithOnPrimary >= WCAG_AA_MIN_CONTRAST,
  };
}

export function applyTenantThemeCssVars(
  primaryHex: string | null | undefined,
  root: HTMLElement = document.documentElement
): PrimaryColorContrastEvaluation {
  const info = evaluatePrimaryColorContrast(primaryHex);
  root.style.setProperty('--color-primary', info.hex);
  root.style.setProperty('--color-primary-rgb', info.rgbChannels);
  root.style.setProperty('--color-on-primary', info.onPrimary);
  root.style.setProperty('--color-primary-text', info.accessibleTextHex);
  root.style.setProperty('--color-primary-text-rgb', info.accessibleTextRgbChannels);
  return info;
}
