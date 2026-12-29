// `npm run old`: the page that stays on the old address and leads to the new one. This is all that Vercel builds (vercel.json).
import path from 'path';
import { defineConfig } from 'vite';
import address from './site.json' with { type: 'json' };

export default defineConfig({
  root: path.resolve(__dirname, 'old'),
  define: { 'import.meta.env.VITE_SITE': JSON.stringify(address.site), 'import.meta.env.VITE_HOST': JSON.stringify(new URL(address.site).host) },
  build: { outDir: path.resolve(__dirname, 'dist-old'), emptyOutDir: true },
});
