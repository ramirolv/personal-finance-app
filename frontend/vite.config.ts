import { pageRoute } from '../src/shared/routes';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import manifest from './manifest.json';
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
  build: { outDir: '../dist/public', emptyOutDir: true },
});
