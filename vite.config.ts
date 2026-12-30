import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {documents} from './legal/build.ts';
import {land} from './land/build.ts';
import base from './firebase-applet-config.json' with { type: 'json' };
import rules from './firebase.json' with { type: 'json' };
import address from './site.json' with { type: 'json' };

// The name of the base stands in two files: the site and the server read one, the rules are published by the other
if (rules.firestore[0].database !== base.firestoreDatabaseId) throw new Error('Имя базы в firebase.json и firebase-applet-config.json разное: правила уйдут не в ту базу');

export default defineConfig(() => {
  return {
    plugins: [react(), documents(process.env), land(process.env)],
    define: { 'import.meta.env.VITE_SITE': JSON.stringify(address.site), 'import.meta.env.VITE_OLD': JSON.stringify(address.old) },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify: file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
