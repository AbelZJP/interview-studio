import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'
import { collectAudio, VoiceUpstreamError } from './voice-stream.mjs'
import { aliyunAsrModel, aliyunTtsModel, resolveAliyunVoiceOrigin } from '../src/voice-endpoints.ts'

export const aliyunVoices = new Set(['xunanchuan_v3.1', 'longanlingxin_v3.1'])

export async function aliyunTts(key, { text, voice, rate, baseUrl }, signal) {
  const origin = resolveAliyunVoiceOrigin(baseUrl)
  if (!origin) throw Error('百炼地址无效')
  const response = await fetch(origin + '/api/v1/services/audio/tts/SpeechSynthesizer', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      'X-DashScope-SSE': 'enable',
    },
    body: JSON.stringify({
      model: aliyunTtsModel,
      input: { text, voice, rate, format: 'mp3', sample_rate: 24000 },
    }),
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new VoiceUpstreamError(response.status, error?.code)
  }
  return collectAudio(response, (line) => {
    if (!line.startsWith('data:')) return
    const { output, code } = JSON.parse(line.slice(5))
    if (code) throw new VoiceUpstreamError(response.status, code)
    if (!output) throw Error('百炼语音合成结果异常')
    return { data: output.audio?.data, complete: output.finish_reason === 'stop' }
  })
}

export function aliyunAsr(apiKey, baseUrl, connect = (url, options) => new WebSocket(url, options)) {
  const origin = resolveAliyunVoiceOrigin(baseUrl)
  if (!origin) throw Error('百炼地址无效')
  const socket = connect(origin.replace('https:', 'wss:') + '/api-ws/v1/inference', {
    headers: { Authorization: 'Bearer ' + apiKey },
    handshakeTimeout: 10000,
    maxPayload: 256_000,
  })
  const taskId = randomUUID().replaceAll('-', '')
  let sentenceIndex = 0
  const command = (action, payload) => socket.send(JSON.stringify({
    header: { action, task_id: taskId, streaming: 'duplex' }, payload,
  }))
  return {
    socket,
    start: () => command('run-task', {
      task_group: 'audio', task: 'asr', function: 'recognition', model: aliyunAsrModel,
      parameters: { format: 'pcm', sample_rate: 16000 }, input: {},
    }),
    audio: (value) => socket.send(value),
    finish: () => command('finish-task', { input: {} }),
    read(raw) {
      const { header, payload } = JSON.parse(raw.toString())
      if (header.event === 'task-started') return { ready: true }
      if (header.event === 'task-finished') return { final: true }
      if (header.event === 'task-failed') throw Error('百炼转写失败')
      if (header.event !== 'result-generated') return
      const sentence = payload?.output?.sentence
      if (!sentence || sentence.heartbeat || typeof sentence.text !== 'string') return
      const index = Number.isInteger(sentence.sentence_id) ? sentence.sentence_id : sentenceIndex
      if (sentence.sentence_end) sentenceIndex = index + 1
      return { result: { index, voice_text_str: sentence.text, slice_type: sentence.sentence_end ? 2 : 1 } }
    },
  }
}
