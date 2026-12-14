/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_STEALTH_GATE_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
