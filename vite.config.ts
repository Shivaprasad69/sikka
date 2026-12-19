import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['sikka-logo.png', 'vana-logo.png', 'solara-logo.png'],
      manifest: {
        name: 'SIKKA',
        short_name: 'SIKKA',
        description: 'Habit-backed minimalist casino powered by Vana Clock & Solara',
        theme_color: '#080808',
        background_color: '#080808',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/sikka-logo.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/sikka-logo.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
});
