import { useEffect, useRef, useState } from 'react'
import { tr } from './core'
import { speechErrorMessage, synthesize } from './cloudSpeech'
import { interviewVoices, type VoiceKeys, type VoiceProvider, type VoiceSettings } from './speech'
import { aliyunAsrModel, aliyunTtsModel, aliyunVoiceOrigin, resolveAliyunVoiceOrigin, volcVoiceOrigin } from './voice-endpoints'

type Props = {
  active: boolean
  en: boolean
  settings: VoiceSettings
  keys: VoiceKeys
  homeAliyun: { key: string; baseUrl: string } | null
  save: (settings: VoiceSettings, keys: VoiceKeys) => void
}

export function VoicePanel({ active, en, settings, keys, homeAliyun, save }: Props) {
  const t = tr(en)
  const current = settings.tts !== 'browser' ? settings.tts : settings.asr
  const [provider, setProvider] = useState<VoiceProvider>(current)
  const [credentials, setCredentials] = useState(keys)
  const [draft, change] = useState(settings)
  const [tts, setTts] = useState(current === 'browser' || settings.tts !== 'browser')
  const [asr, setAsr] = useState(current === 'browser' || settings.asr !== 'browser')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState('')
  const playing = useRef<{ cancel: AbortController; audio?: HTMLAudioElement; url?: string } | null>(null)
  const target = tts ? provider : 'browser'
  const voiceField = target === 'browser' ? en ? 'en' : 'zh' : target === 'aliyun' ? 'aliyunVoice' : 'volcVoice'
  const key = provider === 'browser' ? '' : credentials[provider].trim()
  const validKey = /^[\x21-\x7e]{1,256}$/.test(key)
  const validBase = provider !== 'aliyun' || !!resolveAliyunVoiceOrigin(draft.aliyunBaseUrl)
  const available = interviewVoices(voices, en)

  function stopPreview() {
    const previous = playing.current
    if (!previous) return
    playing.current = null
    previous.cancel.abort()
    if (previous.audio) previous.audio.pause()
    else window.speechSynthesis?.cancel()
    if (previous.url) URL.revokeObjectURL(previous.url)
  }

  useEffect(() => {
    const synth = window.speechSynthesis
    const refresh = () => setVoices(synth?.getVoices() ?? [])
    refresh()
    synth?.addEventListener('voiceschanged', refresh)
    return () => {
      synth?.removeEventListener('voiceschanged', refresh)
      stopPreview()
    }
  }, [])
  useEffect(() => {
    if (!active) {
      stopPreview()
      setPreviewing(false)
    }
  }, [active])

  async function preview() {
    if (previewing) return
    setError('')
    setPreviewing(true)
    const cancel = new AbortController()
    const attempt: NonNullable<typeof playing.current> = { cancel }
    playing.current = attempt
    const text = t('你好，请介绍一下你最近做过的项目。', 'Hello. Tell me about a recent project you worked on.')
    function done(message = '') {
      if (cancel.signal.aborted) return
      stopPreview()
      setPreviewing(false)
      if (message) setError(message)
    }
    try {
      if (target === 'browser') {
        const synth = window.speechSynthesis
        if (!synth) return done(t('浏览器朗读不可用。', 'Browser speech is unavailable.'))
        const speech = new SpeechSynthesisUtterance(text)
        const voice = available.find((item) => item.voiceURI === draft[voiceField])
          ?? available.find((item) => item.localService)
        if (voice) speech.voice = voice
        speech.lang = voice?.lang ?? (en ? 'en-US' : 'zh-CN')
        speech.rate = draft.rate
        speech.onend = () => done()
        speech.onerror = () => done(t('浏览器朗读失败。', 'Browser speech failed.'))
        synth.speak(speech)
        return
      }
      const blob = await synthesize({
        text, voice: draft[voiceField], rate: draft.rate, provider: target,
        baseUrl: target === 'aliyun' ? draft.aliyunBaseUrl : undefined,
      }, key, cancel.signal)
      if (cancel.signal.aborted) return
      attempt.url = URL.createObjectURL(blob)
      const audio = new Audio(attempt.url)
      attempt.audio = audio
      audio.onended = () => done()
      audio.onerror = () => done(t('语音已合成，浏览器无法播放这段音频。', 'Audio was synthesized, but the browser could not play it.'))
      await audio.play()
    } catch (error) {
      done(target === 'browser' ? t('浏览器朗读失败。', 'Browser speech failed.') : speechErrorMessage(error, target, en))
    }
  }

  return (
    <div className="stack">
      <label>
        {t('语音供应商', 'Speech provider')}
        <select value={provider} onChange={(e) => {
          stopPreview()
          setPreviewing(false)
          setError('')
          setProvider(e.target.value as VoiceProvider)
        }}>
          <option value="browser">{t('浏览器语音', 'Browser speech')}</option>
          <option value="aliyun">{t('阿里云百炼', 'Alibaba Cloud Model Studio')}</option>
          <option value="volc">{t('火山方舟 Agent Plan', 'Volcengine Ark Agent Plan')}</option>
        </select>
      </label>
      {provider !== 'browser' && (
        <>
          <label>
            API Key
            <input
              type="password" value={credentials[provider]} autoComplete="off" maxLength={256}
              onChange={(e) => setCredentials({ ...credentials, [provider]: e.target.value })}
            />
          </label>
          {provider === 'aliyun' ? (
            <label>
              {t('百炼业务空间 Base URL（可选）', 'Model Studio workspace base URL (optional)')}
              <input
                type="url" value={draft.aliyunBaseUrl} placeholder={aliyunVoiceOrigin + '/api/v1'} aria-invalid={!validBase}
                onChange={(e) => change({ ...draft, aliyunBaseUrl: e.target.value })}
              />
              {!validBase && <small>{t('请填写阿里云百炼控制台提供的 HTTPS Base URL。', 'Use the HTTPS base URL from the Model Studio console.')}</small>}
            </label>
          ) : (
            <small>Base URL · {volcVoiceOrigin}/api/v3/plan</small>
          )}
          {provider === 'aliyun' && homeAliyun && (
            <button className="secondary" onClick={() => {
              setCredentials({ ...credentials, aliyun: homeAliyun.key })
              change({ ...draft, aliyunBaseUrl: homeAliyun.baseUrl })
            }}>
              {t('复用首页阿里云 Key 和地址', 'Reuse the Alibaba Cloud key and URL from home')}
            </button>
          )}
          <small>
            {provider === 'volc'
              ? t('填写火山方舟 Agent Plan 的专属 API Key，用于豆包语音合成和实时转写。', 'Enter the Ark Agent Plan API key for Doubao synthesis and transcription.')
              : t('使用与 Base URL 同地域的百炼 API Key。', 'Use a Model Studio key from the same region as the base URL.')}
            {' '}{t('Key 保留在当前页面，刷新后需重填。', 'The key stays in this page and clears on reload.')}
          </small>
          <label className="check">
            <input type="checkbox" checked={tts} onChange={(e) => setTts(e.target.checked)} />
            {t('播报题目', 'Question playback')} · {provider === 'aliyun' ? aliyunTtsModel : t('豆包语音合成 2.0', 'Doubao TTS 2.0')}
          </label>
          <label className="check">
            <input type="checkbox" checked={asr} onChange={(e) => setAsr(e.target.checked)} />
            {t('实时转写', 'Live transcription')} · {provider === 'aliyun' ? aliyunAsrModel : t('豆包流式语音识别 2.0', 'Doubao Streaming ASR 2.0')}
          </label>
        </>
      )}
      <div className="row voice-options">
        <label>
          {t('面试官音色', 'Interviewer voice')}
          <select value={draft[voiceField]} onChange={(e) => change({ ...draft, [voiceField]: e.target.value })}>
            {target === 'aliyun' ? (
              <>
                <option value="xunanchuan_v3.1">{t('许南川 · 男声', 'Xu Nanchuan · male')}</option>
                <option value="longanlingxin_v3.1">{t('龙安灵心 · 女声', 'Long Anlingxin · female')}</option>
              </>
            ) : target === 'volc' ? (
              <>
                <option value="zh_male_m191_uranus_bigtts">{t('云舟 2.0 · 男声', 'Yunzhou 2.0 · male')}</option>
                <option value="zh_female_vv_uranus_bigtts">{t('Vivi 2.0 · 女声', 'Vivi 2.0 · female')}</option>
              </>
            ) : (
              <>
                <option value="">{t('自动选择', 'Automatic')}</option>
                {available.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name}{voice.localService ? '' : t('（在线）', ' (online)')}
                  </option>
                ))}
              </>
            )}
          </select>
        </label>
        <label>
          {t('朗读语速', 'Speech rate')}
          <select value={draft.rate} onChange={(e) => change({ ...draft, rate: Number(e.target.value) })}>
            <option value={0.82}>{t('舒缓', 'Relaxed')}</option>
            <option value={0.92}>{t('自然', 'Conversational')}</option>
            <option value={1}>{t('标准', 'Standard')}</option>
            <option value={1.1}>{t('稍快', 'Faster')}</option>
          </select>
        </label>
      </div>
      {error && <small role="status">{error}</small>}
      <div className="row">
        <button className="secondary" disabled={previewing || (target !== 'browser' && (!validKey || !validBase))} onClick={() => void preview()}>
          {previewing ? t('正在试听…', 'Playing preview…') : t('试听音色', 'Preview voice')}
        </button>
        <button
          className="primary"
          disabled={provider !== 'browser' && (tts || asr) && (!validKey || !validBase)}
          onClick={() => save({
            ...draft, tts: tts ? provider : 'browser', asr: asr ? provider : 'browser',
          }, { aliyun: credentials.aliyun.trim(), volc: credentials.volc.trim() })}
        >
          {t('保存语音设置', 'Save speech settings')}
        </button>
      </div>
    </div>
  )
}
