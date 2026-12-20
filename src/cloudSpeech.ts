import pcmWorklet from './pcm-worklet.js?url&no-inline'
import { type CloudProvider } from './speech'
import { tr } from './core'

class SpeechError extends Error {
  constructor(readonly kind: string, readonly detail?: number) { super(kind) }
}

export function speechErrorMessage(error: unknown, provider: CloudProvider, en: boolean) {
  const t = tr(en)
  if (!(error instanceof SpeechError)) {
    if (error instanceof DOMException && error.name === 'NotAllowedError')
      return t('语音已合成，浏览器阻止了播放。请允许此页面播放声音后再试。', 'Audio is ready. Allow this page to play sound and try again.')
    if (error instanceof DOMException && error.name === 'TimeoutError')
      return t('语音请求超时，请稍后重试。', 'Speech request timed out. Try again.')
    return t('无法播放合成音频，请重试。', 'Could not play the synthesized audio. Try again.')
  }
  const key = provider === 'volc'
    ? t('请确认填写的是火山方舟 Agent Plan 专属 API Key。', 'Check that you are using a dedicated Ark Agent Plan API key.')
    : t('请确认百炼 API Key 与 Base URL 的地域和业务空间一致。', 'Check that the Model Studio key matches the region and workspace of the base URL.')
  const descriptions: Record<string, string> = {
    local: t('本机语音接口未加载。请重启项目的 Vite 服务后刷新页面。', 'The local speech API is missing. Restart Vite and refresh the page.'),
    'base-url': t('请填写阿里云百炼控制台提供的 HTTPS Base URL。', 'Use the HTTPS base URL from the Model Studio console.'),
    input: t('语音请求参数无效，请检查所选音色和语速。', 'Invalid speech parameters. Check the voice and rate.'),
    key: t('供应商鉴权失败。', 'Provider authentication failed. ') + key,
    access: t('供应商拒绝了语音访问。请确认语音模型已开通。', 'The provider denied speech access. Check that the speech model is enabled. ') + key,
    quota: t('语音服务余额不足或额度用尽。', 'Speech balance or quota is exhausted.'),
    rate: t('语音请求达到限流，请稍后试。', 'Speech rate limit reached. Try again shortly.'),
    endpoint: t('供应商没有找到语音接口，请核对服务地址与权限。', 'The provider did not find the speech endpoint. Check its address and access.'),
    timeout: t('语音供应商响应超时，请稍后试。', 'The speech provider timed out. Try again shortly.'),
    network: t('无法连接语音服务，请检查网络后重试。', 'Could not reach the speech service. Check your network and retry.'),
    audio: t('语音供应商没有返回完整的音频。', 'The speech provider did not return complete audio.'),
    provider: t('语音供应商拒绝了合成请求，请检查模型和音色权限。', 'The provider rejected synthesis. Check model and voice access.'),
  }
  const message = descriptions[error.kind] ?? t('语音合成失败。', 'Speech synthesis failed.')
  return error.detail ? message + '（' + error.detail + '）' : message
}

function requireLocalVoiceServer() {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) throw new SpeechError('local')
}

export async function voiceAvailability(signal: AbortSignal) {
  requireLocalVoiceServer()
  const r = await fetch('/api/voice/status', { signal })
  if (!r.ok) throw Error()
  const status = await r.json()
  return status?.cloud === true
}

export async function synthesize(
  input: { text: string; voice: string; rate: number; provider: CloudProvider; baseUrl?: string },
  key: string, cancel: AbortSignal,
) {
  requireLocalVoiceServer()
  const r = await fetch('/api/voice/tts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.any([cancel, AbortSignal.timeout(15000)]),
  }).catch((error) => { throw error instanceof TypeError ? new SpeechError('local') : error })
  const type = r.headers.get('content-type') || ''
  if (r.ok && type.startsWith('audio/')) return r.blob()
  if (type.includes('application/json')) {
    const error = await r.json().catch(() => null)
    if (typeof error?.kind === 'string') {
      const detail = Number.isInteger(error.code) ? error.code
        : Number.isInteger(error.upstreamStatus) && error.upstreamStatus !== 200 ? error.upstreamStatus : undefined
      throw new SpeechError(error.kind, detail)
    }
  }
  throw new SpeechError('local')
}

export type SpeechStream = { finish: () => Promise<void>; close: () => void }

export function recognize(
  provider: CloudProvider,
  apiKey: string,
  baseUrl: string | undefined,
  capture: () => Promise<MediaStream>,
  update: (words: string, final: boolean) => void,
  ready: () => void,
  fail: () => void,
): SpeechStream {
  const abort = new AbortController()
  const segments = new Map<number, { text: string; final: boolean }>()
  let context: AudioContext | undefined
  let stream: MediaStream | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let worklet: AudioWorkletNode | undefined
  let socket: WebSocket | undefined
  let connected = false
  let finishing = false
  let timeout = window.setTimeout(failed, 18000)
  let resolveFinish: (() => void) | undefined

  function stopCapture() {
    worklet?.port.close()
    worklet?.disconnect()
    worklet = undefined
    source?.disconnect()
    source = undefined
    stream?.getTracks().forEach((track) => track.stop())
    stream = undefined
    if (context) void context.close().catch(() => {})
    context = undefined
  }

  function close() {
    if (abort.signal.aborted) return
    abort.abort()
    clearTimeout(timeout)
    stopCapture()
    socket?.close()
    resolveFinish?.()
  }

  function failed() {
    if (abort.signal.aborted) return
    close()
    fail()
  }

  async function start() {
    try {
      requireLocalVoiceServer()
      context = new AudioContext({ sampleRate: 16000 })
      const resuming = context.resume()
      // 仍需等待麦克风许可，先接住浏览器的立即拒绝。
      void resuming.catch(() => {})
      const media = await capture()
      if (abort.signal.aborted) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      stream = media
      const ctx = context
      if (!ctx?.audioWorklet || ctx.sampleRate !== 16000) throw Error()
      await resuming
      await ctx.audioWorklet.addModule(pcmWorklet)
      abort.signal.throwIfAborted()
      abort.signal.throwIfAborted()
      const url = new URL('/api/voice/asr-stream', location.origin)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(url)
      socket = ws
      ws.onopen = () => {
        if (!abort.signal.aborted) ws.send(JSON.stringify({ provider, apiKey, baseUrl }))
      }
      ws.onerror = failed
      ws.onclose = failed
      ws.onmessage = ({ data }) => {
        if (abort.signal.aborted) return
        try {
          const { code, result, final } = JSON.parse(data)
          if (code !== 0) return failed()
          if (!connected) {
            source = ctx.createMediaStreamSource(media)
            const node = new AudioWorkletNode(ctx, 'interview-pcm', {
              numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit',
            })
            node.port.onmessage = ({ data }) => {
              if (abort.signal.aborted || ws.readyState !== WebSocket.OPEN) return
              try {
                if (data === 'flushed' && finishing) {
                  stopCapture()
                  ws.send('{"type":"end"}')
                } else if (data instanceof ArrayBuffer) {
                  if (ws.bufferedAmount > 64000) return failed()
                  ws.send(data)
                }
              } catch {
                failed()
              }
            }
            worklet = node
            source.connect(node)
            connected = true
            clearTimeout(timeout)
            ready()
          }
          if (result && typeof result.voice_text_str === 'string') {
            segments.set(result.index, { text: result.voice_text_str, final: result.slice_type === 2 })
            const parts = [...segments].sort(([a], [b]) => a - b).map(([, value]) => value)
            update(parts.map((part) => part.text).join(' '), parts.every((part) => part.final))
          }
          if (final === 1) {
            if (finishing) close()
            else failed()
          }
        } catch {
          failed()
        }
      }
    } catch {
      failed()
    }
  }

  queueMicrotask(() => { if (!abort.signal.aborted) void start() })
  return {
    close,
    finish() {
      if (abort.signal.aborted) return Promise.resolve()
      if (!connected || !worklet || socket?.readyState !== WebSocket.OPEN) {
        close()
        return Promise.resolve()
      }
      finishing = true
      return new Promise<void>((resolve) => {
        resolveFinish = resolve
        timeout = window.setTimeout(close, 2500)
        try {
          worklet?.port.postMessage('flush')
        } catch {
          close()
        }
      })
    },
  }
}
