import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';

const target = process.env.API_URL ?? 'http://localhost:3000';

/**
 * main.tsx waits for the texts from the server and only then imports the app: without a hint the browser would start
 * downloading the app's files after that answer. These parts are announced in index.html, so that they download
 * at the same time as the texts.
 */
const START_PARTS = ['/src/App.tsx', '/src/store/index.ts', '/src/lib/branding.ts'];

function preloadStart(): Plugin {
  return {
    name: 'timba-preload-start',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return;
        const files = new Set<string>();
        const add = (name: string) => {
          if (files.has(name)) return;
          const chunk = bundle[name];
          if (!chunk || chunk.type !== 'chunk') return;
          files.add(name);
          chunk.imports.forEach(add);
        };
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === 'chunk' && chunk.isDynamicEntry && chunk.moduleIds.some((id) => START_PARTS.some((p) => id.endsWith(p)))) add(chunk.fileName);
        }
        return [...files].map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${f}` }, injectTo: 'head' as const }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadStart()],
  server: {
    port: 5173,
    allowedHosts: ['.e2b.app'],
    proxy: {
      '/api': { target, changeOrigin: false },
      '/socket.io': { target, ws: true, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // libraries that change rarely live in their own files: a new version of the app does not make everybody download them again
        manualChunks(id) {
          if (/node_modules\/(?:react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/(?:socket\.io-client|socket\.io-parser|engine\.io-client|engine\.io-parser|@socket\.io\/component-emitter)\//.test(id)) return 'socket';
        },
      },
    },
  },
});
