import { service } from './resolver.mjs'
import qq from './netlify/functions/qq.mjs'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/') {
      return Response.json({
        name: 'Nie Music API',
        platform: 'Cloudflare Workers',
        status: 'running',
      })
    }
    if (url.pathname === '/api/qq') {
      return qq(request, { ip: request.headers.get('CF-Connecting-IP') || 'unknown' })
    }
    return service(request, env, url)
  },
}
