export type CloudProvider = 'aliyun' | 'volc'
export type VoiceProvider = 'browser' | CloudProvider
export type VoiceKeys = Record<CloudProvider, string>
export type VoiceSettings = {
  zh: string
  en: string
  rate: number
  tts: VoiceProvider
  asr: VoiceProvider
  aliyunVoice: string
  aliyunBaseUrl: string
  volcVoice: string
}
export const defaultVoiceSettings: VoiceSettings = {
  zh: '', en: '', rate: 0.92, tts: 'browser', asr: 'browser',
  aliyunVoice: 'xunanchuan_v3.1', aliyunBaseUrl: '', volcVoice: 'zh_male_m191_uranus_bigtts',
}

export function restoreVoiceSettings(saved: VoiceSettings): VoiceSettings {
  const supported = (provider: string) => provider === 'aliyun' || provider === 'volc' ? provider : 'browser'
  return {
    zh: saved.zh ?? '', en: saved.en ?? '', rate: saved.rate ?? defaultVoiceSettings.rate,
    tts: supported(saved.tts), asr: supported(saved.asr),
    aliyunVoice: saved.aliyunVoice ?? defaultVoiceSettings.aliyunVoice,
    aliyunBaseUrl: saved.aliyunBaseUrl ?? '',
    volcVoice: saved.volcVoice ?? defaultVoiceSettings.volcVoice,
  }
}

export function interviewVoices(voices: SpeechSynthesisVoice[], en: boolean) {
  const score = (voice: SpeechSynthesisVoice) => {
    const lang = voice.lang.replaceAll('_', '-').toLowerCase()
    const preferred = en ? lang === 'en-us' : /^(zh-(cn|hans|sg)|cmn)/.test(lang)
    const enhanced = /natural|neural|premium|enhanced|自然|优质|增强/i.test(voice.name)
    return (preferred ? 4 : 0) + (enhanced ? 2 : 0) + (voice.default ? 1 : 0)
  }
  return voices
    .filter((v) => (en ? /^en(?:[-_]|$)/i : /^(?:zh(?![-_]HK)|cmn)(?:[-_]|$)/i).test(v.lang))
    .sort((a, b) => Number(b.localService) - Number(a.localService) || score(b) - score(a))
}

export function spokenQuestion(text: string, en: boolean, spellInitials = !en) {
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(en ? 'en' : 'zh', { granularity: 'sentence' })
    : null
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*(?:[-*•][ \t]+|#{1,6}[ \t]+)/gm, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/[\t ]+/g, ' ')
    .split('\n')
    .flatMap((line) => {
      const spoken = spellInitials
        ? line.trim().replace(/\b(?:AI|API|HTTP|LLM|SQL|SSE|URL)\b/g, (term) => term.split('').join(' '))
        : line.trim()
      return segmenter
        ? Array.from(segmenter.segment(spoken), ({ segment }) => segment.trim())
        : [spoken]
    })
    .filter(Boolean)
}

export function cloudSpeechParts(text: string, en: boolean) {
  const encoder = new TextEncoder()
  const parts: string[] = []
  let current = ''
  let bytes = 0
  for (const sentence of spokenQuestion(text, en, false)) {
    const sentenceBytes = encoder.encode(sentence).length
    if (current && bytes + sentenceBytes + 1 > 450) {
      parts.push(current.trim())
      current = ''
      bytes = 0
    }
    if (current) {
      current += ' '
      bytes++
    }
    for (const character of sentence) {
      const size = encoder.encode(character).length
      if (bytes + size > 450) {
        parts.push(current.trim())
        current = ''
        bytes = 0
      }
      current += character
      bytes += size
    }
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}
