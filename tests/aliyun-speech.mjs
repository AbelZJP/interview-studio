import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { aliyunAsr, aliyunTts } from '../server/aliyun-speech.mjs'
import { bridgeAsr } from '../server/voice-stream.mjs'
import { resolveAliyunVoiceOrigin } from '../src/voice-endpoints.ts'

test('百炼合成使用所选业务空间，并按序合并 SSE 音频', async (t) => {
  const line = (output) => 'event:result\ndata:' + JSON.stringify({ output }) + '\n\n'
  const body = line({ audio: { data: 'YQ==' } }) + line({ audio: { data: 'Yg==' } }) + line({ finish_reason: 'stop' })
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://workspace-id.ap-southeast-1.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer')
    assert.equal(request.headers.Authorization, 'Bearer fixture-key')
    const input = JSON.parse(request.body)
    assert.equal(input.model, 'qwen-audio-3.1-tts-plus')
    assert.equal(input.input.voice, 'xunanchuan_v3.1')
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from(body.slice(0, 43)))
        controller.enqueue(Buffer.from(body.slice(43)))
        controller.close()
      },
    }))
  })
  const audio = await aliyunTts('fixture-key', {
    text: '面试题', voice: 'xunanchuan_v3.1', rate: 0.92,
    baseUrl: 'https://workspace-id.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1',
  })
  assert.equal(audio.toString(), 'ab')
})

test('百炼 Base URL 支持不同地域的官方地址，拒绝其他请求目标', () => {
  assert.equal(resolveAliyunVoiceOrigin(''), 'https://dashscope.aliyuncs.com')
  assert.equal(resolveAliyunVoiceOrigin('https://workspace-id.cn-beijing.maas.aliyuncs.com/api/v1/'), 'https://workspace-id.cn-beijing.maas.aliyuncs.com')
  assert.equal(resolveAliyunVoiceOrigin('https://dashscope-intl.aliyuncs.com/compatible-mode/v1'), 'https://dashscope-intl.aliyuncs.com')
  assert.equal(resolveAliyunVoiceOrigin('https://workspace-id.eu-central-1.maas.aliyuncs.com/api/v1'), 'https://workspace-id.eu-central-1.maas.aliyuncs.com')
  for (const value of ['http://127.0.0.1', 'https://dashscope.aliyuncs.com.example.org', 'https://dashscope.aliyuncs.com@127.0.0.1', 'https://dashscope.aliyuncs.com/api/v1?target=https://example.org']) {
    assert.equal(resolveAliyunVoiceOrigin(value), null)
  }
})

test('百炼上游鉴权错误保留状态与错误码', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 'InvalidApiKey' }, { status: 401 }))
  await assert.rejects(aliyunTts('fixture-key', { text: '面试题', voice: 'xunanchuan_v3.1', rate: 1 }), {
    status: 401, code: 'InvalidApiKey',
  })
})

test('百炼代理转发 PCM，收到收尾指令后交回最后一句', () => {
  class Socket extends EventEmitter {
    readyState = 1
    bufferedAmount = 0
    sent = []
    send(message) { this.sent.push(message) }
    close() { this.readyState = 3; this.emit('close') }
    terminate() { this.close() }
    receive(message, binary = false) { this.emit('message', Buffer.from(message), binary) }
  }
  const client = new Socket()
  const upstream = new Socket()
  bridgeAsr(client, new Map([['aliyun', (key, baseUrl) => aliyunAsr(key, baseUrl, (url, options) => {
    assert.equal(url, 'wss://workspace-id.ap-southeast-1.maas.aliyuncs.com/api-ws/v1/inference')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    return upstream
  })]]))
  const event = (name, payload = {}) => JSON.stringify({ header: { event: name }, payload })
  client.receive('{"provider":"aliyun","apiKey":"fixture-key","baseUrl":"https://workspace-id.ap-southeast-1.maas.aliyuncs.com/api/v1"}')
  upstream.emit('open')
  assert.equal(JSON.parse(upstream.sent[0]).payload.model, 'fun-asr-realtime')
  upstream.receive(event('task-started'))
  const pcm = Buffer.alloc(6400)
  client.receive(pcm, true)
  assert.deepEqual(upstream.sent[1], pcm)
  client.receive('{"type":"end"}')
  assert.equal(JSON.parse(upstream.sent[2]).header.action, 'finish-task')
  upstream.receive(event('result-generated', { output: { sentence: { text: '最后一句', sentence_end: true, sentence_id: 1 } } }))
  upstream.receive(event('task-finished'))
  assert.deepEqual(client.sent.map(JSON.parse), [
    { code: 0 }, { code: 0, result: { index: 1, voice_text_str: '最后一句', slice_type: 2 } }, { code: 0, final: 1 },
  ])
  assert.equal(client.readyState, 3)
})
