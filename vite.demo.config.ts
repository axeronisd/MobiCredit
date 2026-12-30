// `npm run demo`: the preview on invented data, built into dist-demo; `npm run build` puts the same into dist/demo of the site.
// The live Firebase settings do not get into it.
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { land } from './land/build.ts';

const demo = path.resolve(__dirname, 'demo');
// Not --base and --outDir on the command line: Git Bash on Windows turns /demo/ into a path of its own
export default defineConfig(({ mode }) => ({
  root: demo,
  base: mode === 'site' ? '/demo/' : './',
  // Inside the site the page for newcomers is the site itself; the preview alone shows it too
  publicDir: mode === 'site' ? false : path.resolve(__dirname, 'public'),
  plugins: [react(), ...(mode === 'site' ? [] : [land({})])],
  resolve: { alias: [
    { find: /^firebase\/(app|auth|firestore)$/, replacement: path.join(demo, 'fake.ts') },
    { find: /^.*firebase-applet-config\.json$/, replacement: path.join(demo, 'config.json') },
  ] },
  build: { outDir: path.resolve(__dirname, mode === 'site' ? 'dist/demo' : 'dist-demo'), emptyOutDir: true },
}));
