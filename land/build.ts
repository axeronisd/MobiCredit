// Puts the page for newcomers (Land.tsx) into index.html ready-made: it shows at once, while the program is still on its way, and search engines read it.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plugin } from 'vite';
import { Land } from './Land';

export const land = (env: Record<string, string | undefined>): Plugin => ({
  name: 'land',
  transformIndexHtml: (html) => {
    if (!html.includes('<!--land-->')) throw new Error('В index.html нет места для первой страницы: <!--land-->');
    return html.replace('<html', '<html class="land"').replace('<!--land-->', () => renderToStaticMarkup(createElement(Land, { docs: !!env.LEGAL_NAME?.trim(), phone: (env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '') }))
      .replace(/(?<=[\s>(\u00a0][а-яё]{1,2}) (?=\S)/gi, '\u00a0')); // «и», «в», «за» do not hang at the end of a line
  },
});
