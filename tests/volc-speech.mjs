import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync, gunzipSync } from 'node:zlib'
import { volcAsr, volcTts } from '../server/volc-speech.mjs'

test('方舟合成走 Agent Plan 接口，并按序接收 MP3 音频块', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional')
    assert.equal(request.headers['X-Api-Key'], 'fixture-key')
    assert.equal(request.headers['X-Api-Resource-Id'], 'seed-tts-2.0')
    assert.equal(JSON.parse(request.body).req_params.audio_params.speech_rate, -8)
    return new Response('{"code":0,"data":"YQ=="}\n{"code":0,"data":"Yg=="}\n{"code":20000000}')
  })
  const audio = await volcTts('fixture-key', { text: '面试题', voice: 'zh_male_m191_uranus_bigtts', rate: 0.92 })
  assert.equal(audio.toString(), 'ab')
})

test('方舟转写使用带序号的 PCM 数据帧，并处理增量和最终识别结果', () => {
  const sent = []
  const session = volcAsr('fixture-key', undefined, (url, options) => {
    assert.equal(url, 'wss://openspeech.bytedance.com/api/v3/plan/sauc/bigmodel_async')
    assert.equal(options.headers['X-Api-Key'], 'fixture-key')
    assert.equal(options.headers['X-Api-Resource-Id'], 'volc.seedasr.sauc.duration')
    return { send: (frame) => sent.push(frame) }
  })
  session.start()
  assert.equal(JSON.parse(gunzipSync(sent[0].subarray(12))).audio.format, 'pcm')
  const audio = Buffer.alloc(6400, 1)
  const tail = Buffer.alloc(1024, 2)
  session.audio(audio)
  session.audio(tail)
  session.finish()
  assert.equal(sent[1].readInt32BE(4), 2)
  assert.deepEqual(gunzipSync(sent[1].subarray(12)), audio)
  assert.equal(sent[2][1] & 15, 3)
  assert.equal(sent[2].readInt32BE(4), -3)
  assert.deepEqual(gunzipSync(sent[2].subarray(12)), tail)

  const response = (result, final = false) => {
    const payload = gzipSync(JSON.stringify({ result }))
    const header = Buffer.from([0x11, final ? 0x93 : 0x91, 0x11, 0, 0, 0, 0, 1, 0, 0, 0, 0])
    header.writeUInt32BE(payload.length, 8)
    return Buffer.concat([header, payload])
  }
  const partial = response({ text: '正在作答', utterances: [{ text: '正在作答', definite: false }] })
  assert.equal(session.read(partial).result.slice_type, 1)
  assert.equal(session.read(partial).result, undefined)
  assert.deepEqual(session.read(response({ text: '作答完成。' }, true)), {
    ready: true, final: true, result: { index: 0, voice_text_str: '作答完成。', slice_type: 2 },
  })
})
