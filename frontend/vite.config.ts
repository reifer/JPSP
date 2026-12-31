import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function stealthGateHtmlPlugin(enabled: boolean): Plugin {
  return {
    name: 'stealth-gate-meta-robots',
    transformIndexHtml(html) {
      if (!enabled || /name=["']robots["']/i.test(html)) {
        return html;
      }
      return html.replace(
        '</head>',
        '    <meta name="robots" content="noindex, nofollow" />\n  </head>'
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const loadedEnv = loadEnv(mode, path.resolve(__dirname, '..'), '');
  const rawStealth =
    process.env.VITE_STEALTH_GATE_ENABLED ?? loadedEnv.VITE_STEALTH_GATE_ENABLED ?? 'false';
  const stealthEnabled = ['true', '1'].includes(String(rawStealth).trim().toLowerCase());
  const proxyTarget =
    process.env.VITE_DEV_PROXY_TARGET ?? loadedEnv.VITE_DEV_PROXY_TARGET ?? 'http://localhost:3001';

  return {
    envDir: '..',
    plugins: [
      react(),
      stealthGateHtmlPlugin(stealthEnabled),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        manifest: false,
        injectManifest: {
          globIgnores: ['**/heic2any*.js'],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png', 'icons/*.jpeg'],
      }),
    ],
    server: {
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/uploads': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/robots.txt': {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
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
