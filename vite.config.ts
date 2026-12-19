import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { handleSportsRequest } from './api/sports';

function sikkaSportsDevPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'sikka-sports-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/sports', async (req, res) => {
        const rawUrl = req.url || '/';
        const parsed = new URL(rawUrl, 'http://localhost');
        const query: Record<string, string> = {};
        parsed.searchParams.forEach((value, key) => {
          query[key] = value;
        });

        const result = await handleSportsRequest(query, env);
        res.statusCode = result.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        for (const [k, v] of Object.entries(result.headers)) {
          res.setHeader(k, v);
        }
        res.end(JSON.stringify(result.body));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      sikkaSportsDevPlugin(env),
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
  };
});
