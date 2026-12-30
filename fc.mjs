// Alibaba Cloud FC Web function, Node.js 22, start with node fc.mjs on port 9000.
// Set minimum instances to 0 and timeout to 60s. Map /* on the HTTPS domain.
import { isIP } from 'node:net'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { service } from './resolver.mjs'
import qq from './netlify/functions/qq.mjs'

const PAGES_ORIGIN = process.env.PAGES_ORIGIN || 'https://xiaolnne.shop'
const sites = PAGES_ORIGIN.split(',').map(s => s.trim().replace(/\/$/, ''))
const counts = new Map()
let minute, total
function limited(ip, media) {
  const now = Math.floor(Date.now()/60000)
  if (minute !== now) {
    counts.clear()
    total = 0
    minute = now
  }
  if (++total > 600) return true
  const key = (media ? 'media:' : 'api:') + ip
  if (!counts.has(key) && counts.size >= 8192) return true
  const n = (counts.get(key) || 0) + 1
  counts.set(key, n)
  return n > (media ? 30 : 120)
}

async function route(req, signal) {
  if (!req.url.startsWith('/') || req.url.startsWith('//')) return new Response(null,{status:400})
  const url = new URL('https://fc.invalid' + req.url)
  const headers = new Headers()
  for (const name of ['origin','range','content-type','content-length']) {
    if (req.headers[name]) headers.set(name, req.headers[name])
  }
  const origin = headers.get('origin')
  if (origin && !sites.includes(origin)) return new Response(null,{status:403})
  const cors = origin ? {'Access-Control-Allow-Origin':origin, Vary:'Origin'} : {}
  const method = req.method
  if (url.pathname === '/' && method === 'GET')
    return Response.json({name:'Nie Music API', platform:'Alibaba Cloud FC', status:'running'})
  const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1).trim()
  const ip = isIP(forwarded) ? forwarded : req.socket.remoteAddress
  const media = url.pathname === '/api/media'
  if (method !== 'OPTIONS' && limited(ip,media))
    return new Response(null,{status:429,headers:{...cors,'Retry-After':'60'}})
  if (media && process.env.MEDIA_PROXY === 'off')
    return new Response(null,{status:403,headers:cors})
  const init = {method,headers,signal}
  if (url.pathname === '/api/qq') {
    if (method === 'POST') {
      const chunks = []
      let bytes = 0
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        bytes += chunk.length
        if (bytes > 512) return new Response(null,{status:413,headers:cors})
        chunks.push(chunk)
      }
      init.body = Buffer.concat(chunks)
    }
    return qq(new Request(url,init),{ip})
  }
  if (!['GET','HEAD','OPTIONS'].includes(method)) return new Response(null,{status:405,headers:cors})
  return service(new Request(url,init),{PAGES_ORIGIN},url)
}

createServer(async (req,res) => {
  const stop = new AbortController()
  res.once('close',()=>stop.abort())
  try {
    const response = await route(req,stop.signal)
    req.resume()
    res.statusCode = response.status
    for (const [key,value] of response.headers) res.setHeader(key,value)
    if (!response.body || req.method === 'HEAD') {
      res.end()
      await response.body?.cancel()
      return
    }
    // FC detects streamed responses by chunked transfer encoding.
    res.removeHeader('content-length')
    res.setHeader('Transfer-Encoding','chunked')
    await pipeline(Readable.fromWeb(response.body),res,{signal:stop.signal})
  } catch {
    if (res.headersSent || res.destroyed) return res.destroy()
    res.writeHead(502).end()
  }
}).listen(Number(process.env.PORT || 9000),'0.0.0.0')
