import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages repository base path: https://super-sam.github.io/LocQR/
const BASE_PATH = '/LocQR/'

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: BASE_PATH,
        name: 'LocQR — Encrypted QR Vault',
        short_name: 'LocQR',
        description:
          'Hide sensitive data in plain sight. Zero-knowledge AES-256-GCM encrypted QR code generator and scanner.',
        theme_color: '#111315',
        background_color: '#F5F4EF',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'portrait-primary',
        scope: BASE_PATH,
        start_url: BASE_PATH,
        categories: ['security', 'utilities', 'productivity'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Scan & Unlock QR',
            short_name: 'Scan QR',
            description: 'Open the encrypted QR scanner immediately',
            url: `${BASE_PATH}?mode=unlock`,
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Lock Secret QR',
            short_name: 'Lock QR',
            description: 'Encrypt text, links, or credentials into a QR code',
            url: `${BASE_PATH}?mode=lock`,
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
})
