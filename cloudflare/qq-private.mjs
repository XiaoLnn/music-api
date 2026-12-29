// Dedicated Cloudflare Worker. Never log the upstream URL or forward redirects.
const origin = 'https://xiaolnne.shop'
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  Vary: 'Origin'
}
const reply = (status, data = {}) => Response.json(data,{status,headers})
export default {
  async fetch(request,env) {
    if (new URL(request.url).pathname !== '/private/qq') return reply(404)
    if (request.headers.get('Origin') !== origin) return reply(403)
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers})
    if (request.method !== 'POST') return reply(405)
    const key = env.QQ_PRIVATE_KEY
    if (!env.QQ_MUSIC_COOKIE || !key || key.length<32) return reply(503)
    const bytes = new TextEncoder()
    const actual = bytes.encode(request.headers.get('Authorization') || '')
    const expected = bytes.encode('Bearer '+key)
    if (actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual,expected)) return reply(401)
    try {
      const {mid,yz,check} = await request.json()
      if (check === true) return reply(200,{configured:true})
      if (typeof mid !== 'string' || !/^[a-zA-Z0-9]{6,32}$/.test(mid) ||
          !['master','hires','sq','hq'].includes(yz)) return reply(400)
      const url = new URL('https://api.luosu.top/api/qqmusic/')
      url.search = new URLSearchParams({mid,yz,format:'json',cookie:env.QQ_MUSIC_COOKIE})
      const res = await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(13000)})
      if (!res.ok) return reply(502)
      const raw = await res.json()
      const item = raw.data || raw.result || raw
      const d = Array.isArray(item) ? item[0] : item
      if (String(d.songmid || d.songMid || d.mid || mid) !== mid) return reply(422)
      const value = d.play_url || d.playUrl || d.musicUrl || d.music_url || d.url || d.audio_url
      const audio = new URL(value?.url || value)
      if (!['https:','http:'].includes(audio.protocol) || audio.username || audio.password || audio.port ||
        !/(^|\.)(qq\.com|qqmusic\.com|gtimg\.cn|gtimg\.com)$/i.test(audio.hostname) ||
        /cookie|qqmusic_key|qm_keyst|access_token/i.test(decodeURIComponent(audio.href))) return reply(422)
      audio.protocol='https:'
      const rate = Number(d.bitRate || d.bitrate)
      return reply(200,{source:'qq',urls:[audio.href],
        preview:!!(d.freeTrialInfo || d.isTrial || Number(d.is_free_part)),
        quality:rate>0 ? Math.round(rate>2000 ? rate/1000 : rate)+' kbps' : ''})
    } catch { return reply(502) }
  }
}
