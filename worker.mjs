import { service } from './resolver.mjs'
import qq from './netlify/functions/qq.mjs'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/health-upstream') {
      const checks = await Promise.all([
        ['qqmusic/?ss=晴天&format=json&t=50', true],
        ['qqmusic/?ss=晴天', false],
        ['wyrgb/', false],
        ['jhyl/', false],
      ].map(async ([path, original]) => {
        try {
          const r = await fetch('https://api.luosu.top/api/' + path, {
            ...(original ? {cache:'no-store',headers:{Accept:'application/json,text/plain,*/*'}} : {}),
            signal: AbortSignal.timeout(8000)
          })
          const text = await r.text()
          let parsed
          try { parsed = JSON.parse(text) } catch {}
          return {name:path.split('/')[0], original, status:r.status, server:r.headers.get('server'), type:r.headers.get('content-type'), length:text.length, code:Number(parsed?.code)||null, cloudflareError:text.match(/(?:error code: |error |cf-error-code">)(1\d{3})/i)?.[1], gateway:/bad gateway/i.test(text)}
        } catch (e) {return {name:path.split('/')[0],error:e.name}}
      }))
      return Response.json({checks})
    }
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
