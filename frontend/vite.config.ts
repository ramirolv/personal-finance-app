import { readFileSync } from 'node:fs';
import { pageRoute } from '../src/shared/routes';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import manifest from './manifest.json';
// Adjunta los avisos MIT de las versiones instaladas a los paquetes que usan gráficos.
const chartNotices = ['chart.js/LICENSE.md', '@kurkle/color/LICENSE']
  .map((file) => readFileSync(new URL('../node_modules/' + file, import.meta.url), 'utf8'))
  .join('\n');

export default defineConfig({
  plugins: [
    vue(),
    tailwind(),
    VitePWA({
      filename: 'service-worker.js',
      injectRegister: 'script',
      manifest: { ...manifest, display: 'standalone' },
      workbox: {
        inlineWorkboxRuntime: true,
        globPatterns: ['**/*.{css,js,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [pageRoute],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { proxy: { '/api': 'http://127.0.0.1:3000', '/auth': 'http://127.0.0.1:3000' } },
  esbuild: { legalComments: 'eof' },
  build: {
    outDir: '../dist/public',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        banner: (chunk) =>
          chunk.moduleIds.some((id) => /\/node_modules\/(chart\.js|@kurkle\/color)\//.test(id))
            ? '/*! @license\n' + chartNotices + '\n*/'
            : '',
      },
    },
  },
});
