// Netlify QQ playback. Never log the upstream URL or forward redirects.
const origin = 'https://xiaolnne.shop'
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  Vary: 'Origin'
}
const reply = (status, data = {}) => Response.json(data,{status,headers})
// Best-effort per-instance throttle, not a global quota.
const windows = new Map()
function limited(ip) {
  const minute = Math.floor(Date.now()/60000)
  let bucket = windows.get(ip)
  if (!bucket || bucket.minute !== minute) {
    if (windows.size >= 4096) {
      for (const [k,v] of windows) if (v.minute !== minute) windows.delete(k)
      if (windows.size >= 4096) return true
    }
    bucket = {minute,count:0}
    windows.set(ip,bucket)
  }
  return ++bucket.count > 20
}
export const config = { path: '/api/qq' }
export default async function handler(request,context) {
    if (request.headers.get('Origin') !== origin) return reply(403)
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers})
    if (request.method !== 'POST') return reply(405)
    const cookie=process.env.QQ_MUSIC_COOKIE?.trim()
    if (!cookie) return reply(503,{stage:'missing_cookie'})
    if (limited(context.ip)) return reply(429)
    if (Number(request.headers.get('Content-Length'))>512) return reply(413)
    let stage="request"
    try {
      const {mid,yz} = await request.json()
      if (typeof mid !== 'string' || !/^[a-zA-Z0-9]{6,32}$/.test(mid) ||
          !['master','hires','sq','hq'].includes(yz)) return reply(400)
      const url = new URL('https://api.luosu.top/api/qqmusic/')
      url.search = new URLSearchParams({mid,yz,format:'json',cookie})
      stage="upstream_network"
      const res = await fetch(url,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(13000)})
      if (!res.ok) return reply(502,{stage:"upstream_http",status:res.status})
      stage="invalid_json"
      const raw = await res.json()
      stage="missing_audio"
      const item = raw.data || raw.result || raw
      const d = Array.isArray(item) ? item[0] : item
      if (String(d.songmid || d.songMid || d.mid || mid) !== mid) return reply(422,{stage:'mid_mismatch'})
      const value = d.play_url || d.playUrl || d.musicUrl || d.music_url || d.url || d.audio_url
      if (!value) return reply(422,{stage,code:Number(raw.code)||0})
      stage="invalid_audio_url"
      const audio = new URL(value?.url || value)
      if (!['https:','http:'].includes(audio.protocol) || audio.username || audio.password || audio.port ||
        !/(^|\.)(qq\.com|qqmusic\.com|gtimg\.cn|gtimg\.com)$/i.test(audio.hostname) ||
        /cookie|qqmusic_key|qm_keyst|access_token/i.test(decodeURIComponent(audio.href))) return reply(422,{stage:'invalid_audio_url'})
      audio.protocol='https:'
      const rate = Number(d.bitRate || d.bitrate)
      return reply(200,{source:'qq',urls:[audio.href],
        preview:!!(d.freeTrialInfo || d.isTrial || Number(d.is_free_part)),
        quality:rate>0 ? Math.round(rate>2000 ? rate/1000 : rate)+' kbps' : ''})
    } catch(e) { return reply(stage==="request"?400:502,{stage:e.name==="TimeoutError"?"timeout":stage}) }
  }
