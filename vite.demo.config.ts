// `npm run demo`: the preview on invented data, built into dist-demo. The live Firebase settings do not get into it.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const demo = path.resolve(__dirname, 'demo');
export default defineConfig({
  root: demo,
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: [
    { find: /^firebase\/(app|auth|firestore)$/, replacement: path.join(demo, 'fake.ts') },
    { find: /^.*firebase-applet-config\.json$/, replacement: path.join(demo, 'config.json') },
  ] },
  build: { outDir: path.resolve(__dirname, 'dist-demo'), emptyOutDir: true },
});
