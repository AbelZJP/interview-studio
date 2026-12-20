import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudSpeechParts, defaultVoiceSettings, interviewVoices, restoreVoiceSettings, spokenQuestion } from '../src/speech.ts'

test('按面试语言筛选音色，优先显示本地普通话增强音色', () => {
  const voice = (name, lang, localService = true) => ({ name, lang, localService })
  const standard = voice('普通话', 'zh-CN')
  const premium = voice('普通话（增强）', 'zh_CN')
  const cloud = voice('Mandarin Natural', 'zh-CN', false)
  const english = voice('English', 'en-US')
  const cantonese = voice('粤语', 'zh-HK')
  const voices = [cloud, english, standard, cantonese, premium]
  assert.deepEqual(interviewVoices(voices, false), [premium, standard, cloud])
  assert.deepEqual(interviewVoices(voices, true), [english])
})

test('云端播报遵循 UTF-8 大小上限，保留中英文和完整的 Unicode 字符', () => {
  assert.deepEqual(cloudSpeechParts('请解释 API 的设计。再举一个例子。', false), [
    '请解释 API 的设计。 再举一个例子。',
  ])
  const text = '中文🧪API'.repeat(80)
  const parts = cloudSpeechParts(text, false)
  assert.ok(parts.length > 1)
  assert.ok(parts.every((part) => Buffer.byteLength(part) <= 450))
  assert.equal(parts.join(''), text)
})

test('已移除的供应商恢复为浏览器语音，百炼与音色偏好保留', () => {
  const restored = restoreVoiceSettings({ ...defaultVoiceSettings, tts: 'removed-provider', asr: 'aliyun', rate: 1.1 })
  assert.equal(restored.tts, 'browser')
  assert.equal(restored.asr, 'aliyun')
  assert.equal(restored.rate, 1.1)
})

test('按句分段，保留小数与句子内容，中文技术缩写按字母朗读', () => {
  assert.deepEqual(spokenQuestion('请介绍 `API` 的设计。\n- 如何将延迟控制在 1.5 秒内？', false), [
    '请介绍 A P I 的设计。',
    '如何将延迟控制在 1.5 秒内？',
  ])
  assert.deepEqual(spokenQuestion('Walk me through the API. What would you improve?', true), [
    'Walk me through the API.',
    'What would you improve?',
  ])
})
