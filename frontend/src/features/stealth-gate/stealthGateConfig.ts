export function isStealthGateEnabled(): boolean {
  return import.meta.env.VITE_STEALTH_GATE_ENABLED === 'true';
}
