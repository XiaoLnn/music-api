import { service } from '../resolver.mjs';
import { Readable } from 'node:stream';
export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'https://' + req.headers.host);
    const headers = new Headers();
    for (const [k,v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const response = await service(new Request(url, {method:req.method, headers}), {PAGES_ORIGIN:process.env.PAGES_ORIGIN || 'https://xiaolnne.shop'}, url);
    res.statusCode = response.status;
    for (const [k,v] of response.headers) res.setHeader(k,v);
    if (!response.body) return res.end();
    Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) res.status(502).json({error:'代理请求失败'}); else res.destroy(); }
}
