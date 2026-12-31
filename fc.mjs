// Alibaba Cloud FC Web function, Node.js 20+, start with node fc.mjs on port 9000.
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
// Per warm instance only. Keep audio, user links, random endpoints and NDJSON live.
const ttl = new Map([['search',600000],['lyrics',86400000],['popular',1800000],['chart',600000],['playlist',600000]])
const metadata = new Map()
const pending = new Map()
const activeMedia = new Map()
const expensive = new Set(['play','search','lyrics','playlist','radar','duck','chart','art'])
function reusable(action, data, query) {
  if (!data || data.error || data.offline || data.partial || data.limited) return false
  if (action === 'lyrics') return typeof data.lrc === 'string' && !!data.lrc.trim()
  if (action === 'popular') return data.playlists?.length >= 3
  if (action === 'search' && !query.has('mid') && data.tracks?.length <= 2) return false
  return data.tracks?.length && !data.tracks.some(t => t.url || t.urls || t.playUrl)
}
async function resolveMetadata(request, url, origin) {
  const query = url.searchParams
  const action = query.get('action')
  const run = () => service(request,{PAGES_ORIGIN},url)
  if (request.method !== 'GET' || url.pathname !== '/api/music' || !ttl.has(action) ||
      query.has('link') || query.has('refresh') || query.has('progress') || url.search.length > 1500)
    return run()
  query.sort()
  const key = JSON.stringify([origin,query.toString()])
  const hit = metadata.get(key)
  const respond = result => new Response(result.body,{status:result.status,headers:result.headers})
  if (hit?.until > Date.now()) return respond(hit)
  metadata.delete(key)
  if (!pending.has(key)) {
    if (pending.size >= 32) return new Response(null,{status:429,headers:throttleHeaders(origin)})
    const task = run().then(async response => {
      const body = await response.text()
      const result = {body,status:response.status,headers:response.headers}
      if (response.ok && body.length <= 64000 && reusable(action, JSON.parse(body), query)) {
        if (metadata.size >= 64) metadata.delete(metadata.keys().next().value)
        result.until = Date.now() + ttl.get(action)
        metadata.set(key,result)
      }
      return result
    }).finally(() => pending.delete(key))
    pending.set(key,task)
  }
  return respond(await pending.get(key))
}
function throttleHeaders(origin) {
  return {'Retry-After':'60','Cache-Control':'no-store',Vary:'Origin',
    ...(origin ? {'Access-Control-Allow-Origin':origin,'Access-Control-Expose-Headers':'Retry-After'} : {})}
}

let minute, total
function limited(ip, media, costly) {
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
  if (n > (media ? 30 : 120)) return true
  if (!costly) return false
  const heavy = 'heavy:' + ip
  counts.set(heavy, (counts.get(heavy) || 0) + 1)
  return counts.get(heavy) > 60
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
    return Response.json({name:'Nie Music API', platform:'Alibaba Cloud FC', status:'running', version:'v3'})
  const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1).trim()
  const ip = isIP(forwarded) ? forwarded : req.socket.remoteAddress
  const media = url.pathname === '/api/media'
  const costly = url.pathname === '/api/qq' || (url.pathname === '/api/music' && expensive.has(url.searchParams.get('action')))
  if (method !== 'OPTIONS' && limited(ip,media,costly))
    return new Response(null,{status:429,headers:throttleHeaders(origin)})
  if (media && process.env.MEDIA_PROXY === 'off')
    return new Response(null,{status:403,headers:cors})
  if (media && method === 'GET') {
    if ((activeMedia.get(ip) || 0) >= 4)
      return new Response(null,{status:429,headers:throttleHeaders(origin)})
    activeMedia.set(ip,(activeMedia.get(ip) || 0) + 1)
    signal.addEventListener('abort', () => {
      const left = activeMedia.get(ip) - 1
      if (left) activeMedia.set(ip,left)
      else activeMedia.delete(ip)
    },{once:true})
  }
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
  return resolveMetadata(new Request(url,init),url,origin)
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
