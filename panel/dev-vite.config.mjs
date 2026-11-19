import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import appConfig from './client/vite.config.ts';

const appPath = (dir) => fileURLToPath(new URL(dir, import.meta.url));

export default mergeConfig(appConfig, {
  server: {
    fs: { allow: ['client', 'shared', 'node_modules'].map(appPath) },
    proxy: { '/site': { target: 'http://127.0.0.1:3002', ws: true, changeOrigin: true } },
  },
});
