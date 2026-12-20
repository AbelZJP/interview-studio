export const aliyunVoiceOrigin = 'https://dashscope.aliyuncs.com'
export const volcVoiceOrigin = 'https://openspeech.bytedance.com'
export const aliyunTtsModel = 'qwen-audio-3.1-tts-plus'
export const aliyunAsrModel = 'fun-asr-realtime'

const dashscopeHosts = new Set([
  'dashscope.aliyuncs.com',
  'dashscope-intl.aliyuncs.com',
  'dashscope-us.aliyuncs.com',
  'cn-hongkong.dashscope.aliyuncs.com',
])

export function resolveAliyunVoiceOrigin(baseUrl: unknown = '') {
  if (typeof baseUrl !== 'string') return null
  const value = baseUrl.trim()
  if (!value) return aliyunVoiceOrigin
  const host = /^https:\/\/([a-z0-9.-]+)(?:\/(?:api|compatible-mode)\/v1)?\/?$/i.exec(value)?.[1].toLowerCase()
  if (!host) return null
  const workspace = /^[a-z0-9-]+\.[a-z0-9-]+\.maas\.aliyuncs\.com$/.test(host)
  return dashscopeHosts.has(host) || workspace ? 'https://' + host : null
}
