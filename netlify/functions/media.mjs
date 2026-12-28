import { service } from '../../resolver.mjs';
export default async function handler(request) {
  const url = new URL(request.url);
  url.pathname = '/api/media';
  return service(request, { PAGES_ORIGIN: process.env.PAGES_ORIGIN || 'https://xiaolnne.shop' }, url);
}
export const config = { path: '/api/media' };
