import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const forkAsset = (filename) => fileURLToPath(new URL(`../../packages/react/dist/${filename}`, import.meta.url));

export default defineConfig({
  base: './',
  publicDir: false,
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: '@xyflow/react/xy-theme.css', replacement: forkAsset('xy-theme.css') },
      { find: '@xyflow/react/dist/style.css', replacement: forkAsset('style.css') },
      { find: /^@xyflow\/react$/, replacement: forkAsset('index.js') },
    ],
  },
  build: { rolldownOptions: { output: { codeSplitting: false } } },
});
