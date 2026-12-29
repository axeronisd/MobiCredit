// The server on Google (Firebase Functions). Behind Hosting it sees a technical address, so its own one comes from site.json.
import { onRequest } from 'firebase-functions/https';
import address from '../site.json' with { type: 'json' };
import server from './index.ts';

export const api = onRequest({ region: address.region, secrets: ['FINIK_API_KEY', 'FINIK_PRIVATE_KEY'], invoker: 'public', maxInstances: 5, memory: '512MiB', timeoutSeconds: 60 }, async (req, res) => {
  const headers = new Headers(Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === 'string'));
  const answer = await server.fetch(new Request(address.site + req.originalUrl, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.rawBody }));
  answer.headers.forEach((value, name) => res.setHeader(name, value));
  res.status(answer.status).send(await answer.text());
});
