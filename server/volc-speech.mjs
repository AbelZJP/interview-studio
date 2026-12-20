import { randomUUID } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import WebSocket from 'ws'
import { collectAudio, VoiceUpstreamError } from './voice-stream.mjs'
import { volcVoiceOrigin } from '../src/voice-endpoints.ts'

export const volcVoices = new Set(['zh_female_vv_uranus_bigtts', 'zh_male_m191_uranus_bigtts'])

export async function volcTts(key, { text, voice, rate }, signal) {
  const response = await fetch(volcVoiceOrigin + '/api/v3/plan/tts/unidirectional', {
    method: 'POST',
    headers: {
      'X-Api-Key': key, 'X-Api-Resource-Id': 'seed-tts-2.0',
      'X-Api-Request-Id': randomUUID(), 'Content-Type': 'application/json',
    },
    body: JSON.stringify({ req_params: {
      text, speaker: voice,
      audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: Math.round((rate - 1) * 100) },
    } }),
    redirect: 'error',
    signal,
  })
  if (!response.ok) throw new VoiceUpstreamError(response.status)
  return collectAudio(response, (line) => {
    if (!line) return
    const { code = 0, data } = JSON.parse(line)
    if (code !== 0 && code !== 20000000) throw new VoiceUpstreamError(response.status, code)
    return { data, complete: code === 20000000 }
  })
}

// 四字节协议头后依次写入有符号序号、压缩后数据长度和数据。
function requestFrame(sequence, payload, type, last = false) {
  const bytes = gzipSync(payload)
  const header = Buffer.alloc(12)
  header.set([0x11, (type << 4) | (last ? 3 : 1), type === 1 ? 0x11 : 0x01, 0])
  header.writeInt32BE(last ? -sequence : sequence, 4)
  header.writeUInt32BE(bytes.length, 8)
  return Buffer.concat([header, bytes])
}

function responseFrame(raw) {
  if (raw.length < 8 || raw[0] >>> 4 !== 1 || raw[1] >>> 4 !== 9) throw Error('方舟转写响应异常')
  const flags = raw[1] & 15
  const offset = (raw[0] & 15) * 4 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
  if (offset < 4 || raw.length < offset + 4) throw Error('方舟转写响应不完整')
  const payload = raw.subarray(offset + 4)
  if (raw.readUInt32BE(offset) !== payload.length) throw Error('方舟转写数据长度不符')
  const type = raw[2] & 15
  if (type > 1) throw Error('方舟转写压缩格式不支持')
  const body = payload.length
    ? JSON.parse((type === 1 ? gunzipSync(payload, { maxOutputLength: 512_000 }) : payload).toString())
    : {}
  if (body.code && body.code !== 20000000) throw Error('方舟转写失败')
  return { body, final: !!(flags & 2) }
}

export function volcAsr(apiKey, _baseUrl, connect = (url, options) => new WebSocket(url, options)) {
  const id = randomUUID()
  const socket = connect(volcVoiceOrigin.replace('https:', 'wss:') + '/api/v3/plan/sauc/bigmodel_async', {
    headers: {
      'X-Api-Key': apiKey, 'X-Api-Resource-Id': 'volc.seedasr.sauc.duration',
      'X-Api-Request-Id': id, 'X-Api-Connect-Id': id, 'X-Api-Sequence': '-1',
    },
    handshakeTimeout: 10000, maxPayload: 256_000,
  })
  let sequence = 1
  let pending
  let previous = ''
  let previousFinal = false
  return {
    socket,
    start: () => socket.send(requestFrame(sequence++, JSON.stringify({
      user: { uid: id },
      audio: { format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 },
      request: { model_name: 'bigmodel', show_utterances: true, enable_nonstream: true },
    }), 1)),
    audio(value) {
      // 最后一帧要携带与负序号对应的音频，因此保留最新的一帧。
      if (pending) socket.send(requestFrame(sequence++, pending, 2))
      pending = value
    },
    finish: () => socket.send(requestFrame(sequence++, pending ?? Buffer.alloc(320), 2, true)),
    read(raw) {
      const { body, final } = responseFrame(raw)
      const result = Array.isArray(body.result) ? body.result[0] : body.result
      const text = result?.text
      if (typeof text !== 'string' || !text.trim()) return { ready: true, final }
      const utterances = result.utterances
      const stable = final || !!(utterances?.length && utterances.every((part) => part.definite)
        && utterances.map((part) => part.text).join('').replace(/\s+/g, '') === text.replace(/\s+/g, ''))
      if (previous === text && previousFinal === stable) return { ready: true, final }
      previous = text
      previousFinal = stable
      return { ready: true, final, result: { index: 0, voice_text_str: text, slice_type: stable ? 2 : 1 } }
    },
  }
}
