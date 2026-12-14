import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(__dirname, '..'), '');
  const stealthEnabled =
    (env.VITE_STEALTH_GATE_ENABLED ?? process.env.VITE_STEALTH_GATE_ENABLED) === 'true';

  return {
    envDir: '..',
    plugins: [
      react(),
      {
        name: 'stealth-gate-html',
        transformIndexHtml(html) {
          if (!stealthEnabled) return html;
          return html
            .replace(/<title>.*?<\/title>/, '<title>Lighthouse</title>')
            .replace(
              /<meta name="theme-color" content="[^"]*"\s*\/>/,
              '<meta name="theme-color" content="#FFFFFF" />\n    <meta name="robots" content="noindex, nofollow" />'
            );
        },
      },
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png'],
        manifest: {
          name: stealthEnabled ? 'Lighthouse' : 'Sistema Jovens PSP',
          short_name: stealthEnabled ? 'Lighthouse' : 'Jovens PSP',
          description: stealthEnabled
            ? 'Sistema Lighthouse'
            : 'Gestão Integrada da Juventude do Presbitério',
          theme_color: stealthEnabled ? '#FFFFFF' : '#1E3A8A',
          background_color: stealthEnabled ? '#FFFFFF' : '#F8FAFC',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-512x512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
            recharts: ['recharts'],
            'lucide-react': ['lucide-react'],
          },
        },
      },
    },
  };
});
