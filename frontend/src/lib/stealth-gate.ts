export function isBuildTimeStealthGateEnabled(): boolean {
  const raw = import.meta.env.VITE_STEALTH_GATE_ENABLED;
  return ['true', '1'].includes(String(raw ?? '').trim().toLowerCase());
}

export function syncStealthGateMetaTag(runtimeFlag?: boolean): void {
  if (typeof document === 'undefined') return;
  const active = runtimeFlag === true || isBuildTimeStealthGateEnabled();
  if (!active) return;

  let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'robots';
    document.head.appendChild(meta);
  }
  meta.content = 'noindex, nofollow';
}

export function syncPwaHeadLinks(igrejaSlug?: string | null): void {
  if (typeof document === 'undefined') return;
  const slug = igrejaSlug?.trim() || null;
  const suffix = slug ? `?igreja=${encodeURIComponent(slug)}` : '';

  const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (manifestLink) {
    manifestLink.href = `/api/v1/public/manifest.webmanifest${suffix}`;
  }

  const appleTouchIcon = document.querySelector(
    'link[rel="apple-touch-icon"]'
  ) as HTMLLinkElement | null;
  if (appleTouchIcon) {
    appleTouchIcon.href = `/api/v1/public/icone-pwa/180${suffix}`;
  }
}
