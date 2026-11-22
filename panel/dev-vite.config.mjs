import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import appConfig from './client/vite.config.ts';

const appPath = (dir) => fileURLToPath(new URL(dir, import.meta.url));

export default mergeConfig(appConfig, {
  server: {
    host: process.env.TIMBA_DEV_WEB_HOST || '127.0.0.1',
    fs: { allow: ['client', 'shared', 'node_modules'].map(appPath) },
    proxy: {
      '/site': { target: `http://127.0.0.1:${process.env.TIMBA_DEV_DOCS_PORT}`, ws: true, changeOrigin: true },
    },
  },
});
