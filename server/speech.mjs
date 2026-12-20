import { aliyunAsr, aliyunTts, aliyunVoices } from './aliyun-speech.mjs'
import { volcAsr, volcTts, volcVoices } from './volc-speech.mjs'
import { attachAsr, validApiKey, VoiceUpstreamError } from './voice-stream.mjs'
import { resolveAliyunVoiceOrigin } from '../src/voice-endpoints.ts'

const providers = new Map([
  ['aliyun', { asr: aliyunAsr, tts: aliyunTts, voices: aliyunVoices }],
  ['volc', { asr: volcAsr, tts: volcTts, voices: volcVoices }],
])

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function isLocal(req) {
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return false
  const host = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')
  const origin = req.headers.origin
  return host && (!origin || origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host)
}

export function speechApi() {
  async function handle(req, res, next) {
    const path = req.url?.split('?')[0]
    if (path !== '/api/voice/status' && path !== '/api/voice/tts') return next()
    res.setHeader('Cache-Control', 'no-store')
    if (!isLocal(req)) return reply(res, 403, { kind: 'local' })
    const status = path === '/api/voice/status'
    if (req.method !== (status ? 'GET' : 'POST')) return reply(res, 405, { error: '请求方式不支持。' })
    if (status) return reply(res, 200, { cloud: true })

    try {
      const key = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1]
      if (!validApiKey(key)) return reply(res, 401, { kind: 'key' })
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
        return reply(res, 415, { error: '请发送 JSON。' })
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (Buffer.byteLength(body) > 4096) return reply(res, 413, { error: '请求过大。' })
      }
      let input
      try { input = JSON.parse(body) } catch { return reply(res, 400, { error: '请求格式不正确。' }) }
      const { text, voice, rate, provider, baseUrl } = input || {}
      const speech = providers.get(provider)
      if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > 450 ||
          !speech?.voices.has(voice) || typeof rate !== 'number' || rate < 0.5 || rate > 2)
        return reply(res, 400, { kind: 'input' })
      if (provider === 'aliyun' && !resolveAliyunVoiceOrigin(baseUrl))
        return reply(res, 400, { kind: 'base-url' })

      const cancel = new AbortController()
      res.once('close', () => cancel.abort())
      const audio = await speech.tts(key, { text, voice, rate, baseUrl }, AbortSignal.any([cancel.signal, AbortSignal.timeout(10000)]))
      if (!res.destroyed) {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' })
        res.end(audio)
      }
    } catch (error) {
      if (res.destroyed || res.headersSent) return
      if (error instanceof VoiceUpstreamError) {
        const { status, code } = error
        const kind = status === 401 || code === 'InvalidApiKey' ? 'key'
          : status === 402 || code === 'Arrearage' || code === 'AllocationQuota.FreeTierOnly' ? 'quota'
          : status === 403 || code === 'AccessDenied' ? 'access'
          : status === 429 ? 'rate' : status === 404 ? 'endpoint' : 'provider'
        return reply(res, 502, { kind, upstreamStatus: status, ...(Number.isInteger(code) ? { code } : {}) })
      }
      const kind = error?.name === 'TimeoutError' ? 'timeout' : error instanceof TypeError ? 'network' : 'audio'
      reply(res, 502, { kind })
    }
  }

  const attach = (server) => {
    server.middlewares.use(handle)
    if (server.httpServer) attachAsr(server.httpServer, isLocal,
      new Map([...providers].map(([id, provider]) => [id, provider.asr])))
  }
  return { name: 'interview-cloud-speech', configureServer: attach, configurePreviewServer: attach }
}
