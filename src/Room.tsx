import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  MonitorUp,
  PhoneOff,
  SkipForward,
  RotateCcw,
  Check,
  Pause,
  Play,
  Settings2,
  Download,
  Circle,
  MessageSquareText,
  Clock3,
} from 'lucide-react'
import { type Session, tr } from './core'
import { clock, download, transcript, type Recording } from './services'
import { cloudSpeechParts, interviewVoices, spokenQuestion, type VoiceKeys, type VoiceSettings } from './speech'
import { recognize, synthesize, voiceAvailability, type SpeechStream } from './cloudSpeech'

type Props = {
  addClip: (clip: Recording) => void
  v: Session
  save: (s: Session) => void
  submit: (s: Session, a: string, end?: boolean) => void
  notify: (s: string) => void
  busy: boolean
  leave: () => void
  voiceSettings: VoiceSettings
  voiceKeys: VoiceKeys
}
type SpeechInput = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  abort: () => void
  onerror: (e: { error: string }) => void
  onend: () => void
  onresult: (e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void
}
async function capture(options: MediaStreamConstraints) {
  let expired = false
  let timeout = 0
  const access = navigator.mediaDevices.getUserMedia(options).then((stream) => {
    if (expired) stream.getTracks().forEach((track) => track.stop())
    return stream
  })
  try {
    return await Promise.race([
      access,
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => {
          expired = true
          reject(Error('timeout'))
        }, 15000)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}
const halt = (s?: MediaStream | null) => s?.getTracks().forEach((t) => t.stop())
export function Room({
  v, addClip, save, submit, notify, busy, leave, voiceSettings, voiceKeys,
}: Props) {
  const t = tr(v.setup.en)
  const [started, start] = useState(false),
    [sound, volume] = useState(true),
    [talk, speaking] = useState(false)
  const [mic, listen] = useState(false),
    [auto, automatic] = useState(true),
    [paused, pause] = useState(false)
  const [includeAudio, withAudio] = useState(false),
    [preparing, prepare] = useState(false)
  const [cam, camera] = useState(false),
    [share, sharing] = useState(false),
    [rec, recording] = useState(false)
  const [devices, options] = useState<MediaDeviceInfo[]>([]),
    [device, pick] = useState({ audio: '', video: '' })
  const [voiceStatus, setVoiceStatus] = useState<boolean | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [settings, settingsOpen] = useState(false),
    [testing, test] = useState(false),
    [level, meter] = useState(0)
  const [seconds, tick] = useState(v.seconds)
  const current = v.turns[v.index]
  const [answer, type] = useState(current?.draft || '')
  const video = useRef<HTMLVideoElement>(null),
    screen = useRef<HTMLVideoElement>(null)
  const webcam = useRef<MediaStream | null>(null),
    display = useRef<MediaStream | null>(null),
    audio = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null),
    recognition = useRef<SpeechInput | null>(null)
  const cloudInput = useRef<SpeechStream | null>(null)
  const submitting = useRef(false)
  const autoSubmit = useRef(auto)
  const player = useRef<HTMLAudioElement>(null)
  const fetchVoice = useRef<AbortController | null>(null)
  const voiceCache = useRef(new Map<string, string>())
  const captureId = useRef(0),
    micTest = useRef(0),
    alive = useRef(true),
    silence = useRef(0),
    voiceId = useRef(0),
    voicePause = useRef(0),
    utterance = useRef<SpeechSynthesisUtterance | null>(null),
    lastQuestionIndex = useRef(v.index),
    latest = useRef(v),
    text = useRef(answer)
  const scroll = useRef<HTMLDivElement>(null)
  const active = started && !paused && !busy
  const cloudTts = voiceSettings.tts !== 'browser'
  const cloudAsr = voiceSettings.asr !== 'browser'
  const asrKey = voiceSettings.asr === 'browser' ? '' : voiceKeys[voiceSettings.asr]
  const ttsKey = voiceSettings.tts === 'browser' ? '' : voiceKeys[voiceSettings.tts]
  const voiceProviderLabel = (provider: VoiceSettings['tts']) => provider === 'aliyun'
    ? t('阿里云百炼', 'Alibaba Cloud')
    : provider === 'volc' ? t('火山方舟', 'Volcengine Ark') : t('浏览器', 'Browser')
  const voiceProblem = voiceStatus === false
    ? t('云端语音需要通过本机 Vite 服务使用。', 'Cloud speech requires the local Vite server.')
    : (cloudTts && !ttsKey) || (cloudAsr && !asrKey)
      ? t('请在首页 AI 引擎设置中填写语音 API Key。', 'Enter the speech API key in the home AI engine settings.')
      : ''
  const main = v.turns.slice(0, v.index + 1).filter((x) => x.parent == null).length
  latest.current = v
  text.current = answer
  autoSubmit.current = auto
  function draft(a: string) {
    const s = latest.current
    return {
      ...s,
      seconds,
      turns: s.turns.map((turn, i) => (i === s.index ? { ...turn, draft: a } : turn)),
    }
  }
  function stopPlayer(audio = player.current) {
    if (!audio) return
    audio.onended = null
    audio.onerror = null
    audio.pause()
    audio.removeAttribute('src')
  }
  function cancelVoice() {
    voiceId.current++
    clearTimeout(voicePause.current)
    fetchVoice.current?.abort()
    fetchVoice.current = null
    stopPlayer()
    window.speechSynthesis?.cancel()
    utterance.current = null
    speaking(false)
  }
  function stopInput() {
    clearTimeout(silence.current)
    cloudInput.current?.close()
    cloudInput.current = null
    setConnecting(false)
    const r = recognition.current
    recognition.current = null
    r?.abort()
  }
  function read(question = current.q) {
    stopInput()
    cancelVoice()
    const id = voiceId.current
    const audio = player.current
    const provider = voiceSettings.tts
    if (provider === 'browser' || !audio) return readBrowser(question, id)
    if (!ttsKey) {
      notify(t('请在首页 AI 引擎设置中填写语音 API Key。当前使用浏览器朗读。', 'Enter the speech API key in the home AI engine settings. Using browser speech now.'))
      return readBrowser(question, id)
    }
    const options = {
      provider, voice: provider === 'aliyun' ? voiceSettings.aliyunVoice : voiceSettings.volcVoice,
      rate: voiceSettings.rate, baseUrl: provider === 'aliyun' ? voiceSettings.aliyunBaseUrl : undefined,
    }
    const controller = new AbortController()
    fetchVoice.current = controller
    const parts = cloudSpeechParts(question, v.setup.en)
    speaking(true)
    const sink = audio
    function fallback() {
      if (controller.signal.aborted || id !== voiceId.current) return
      controller.abort()
      fetchVoice.current = null
      stopPlayer()
      notify(t('云端播报失败，已尝试使用浏览器朗读。', 'Cloud playback failed. Using browser speech.'))
      readBrowser(question, id)
    }
    async function playPart(index: number) {
      if (controller.signal.aborted) return
      const text = parts[index]
      if (!text) {
        speaking(false)
        return
      }
      try {
        const input = { ...options, text }
        const key = JSON.stringify(input)
        const cached = voiceCache.current
        let url = cached.get(key)
        if (!url) {
          const blob = await synthesize(input, ttsKey, controller.signal)
          if (controller.signal.aborted) return
          url = URL.createObjectURL(blob)
          cached.set(key, url)
          if (cached.size > 24) {
            const oldest = cached.keys().next().value!
            URL.revokeObjectURL(cached.get(oldest)!)
            cached.delete(oldest)
          }
        }
        sink.onended = () => { void playPart(index + 1) }
        sink.onerror = fallback
        sink.src = url
        await sink.play()
      } catch {
        fallback()
      }
    }
    void playPart(0)
  }
  function readBrowser(question: string, id: number) {
    const synth = window.speechSynthesis
    if (!synth) {
      speaking(false)
      if (!cloudTts) volume(false)
      notify(t('浏览器不支持朗读，可直接阅读题目。', 'Speech playback unavailable.'))
      return
    }
    const parts = spokenQuestion(question, v.setup.en)
    if (!parts.length) return speaking(false)
    const voices = interviewVoices(synth.getVoices(), v.setup.en)
    const preference = voiceSettings[v.setup.en ? 'en' : 'zh']
    const voice = voices.find((item) => item.voiceURI === preference) ?? voices.find((item) => item.localService)
    speaking(true)
    function play(index: number) {
      if (id !== voiceId.current) return
      const part = parts[index]
      if (!part) {
        utterance.current = null
        speaking(false)
        return
      }
      const u = new SpeechSynthesisUtterance(part)
      u.lang = voice?.lang || (v.setup.en ? 'en-US' : 'zh-CN')
      if (voice) u.voice = voice
      u.rate = voiceSettings.rate
      u.onend = () => {
        if (id !== voiceId.current) return
        if (index + 1 === parts.length) play(index + 1)
        else voicePause.current = window.setTimeout(() => play(index + 1), 120)
      }
      u.onerror = () => {
        if (id !== voiceId.current) return
        cancelVoice()
        notify(t('朗读未启动，请点击重播或查看字幕。', 'Playback failed. Replay or read the captions.'))
      }
      utterance.current = u
      synth.speak(u)
    }
    play(0)
  }
  function stopRecord() {
    captureId.current++
    if (recorder.current?.state === 'recording') recorder.current.stop()
    recording(false)
  }
  function stopAll() {
    stopRecord()
    cancelVoice()
    stopInput()
    halt(webcam.current)
    halt(display.current)
    halt(audio.current)
  }
  const complete = useRef(() => {})
  complete.current = () => send()
  async function send(end = false, skip = false) {
    if (!active || submitting.current) return
    const pendingInput = cloudInput.current
    if (!text.current.trim() && !pendingInput && !end && !skip) return
    if (
      end &&
      !confirm(t('结束面试并生成报告？当前回答也会保存。', 'Finish and include the current answer?'))
    )
      return
    if (
      skip &&
      text.current &&
      !confirm(t('跳过将放弃本题草稿，确定吗？', 'Discard this draft and skip?'))
    )
      return
    submitting.current = true
    try {
      if (pendingInput && !skip) {
        setFinalizing(true)
        clearTimeout(silence.current)
        await pendingInput.finish()
      }
      if (!alive.current) return
      const a = skip ? '' : text.current.trim()
      stopInput()
      if (!a && !end && !skip) {
        listen(false)
        notify(t('暂未转写到文字，请重新开启麦克风或打字作答。', 'No speech was transcribed. Restart the mic or type.'))
        return
      }
      cancelVoice()
      if (end) stopAll()
      submit({ ...latest.current, seconds }, a, end)
    } finally {
      submitting.current = false
      if (alive.current) setFinalizing(false)
    }
  }
  useEffect(() => {
    alive.current = true
    const playback = player.current
    return () => {
      alive.current = false
      stopAll()
      stopPlayer(playback)
      voiceCache.current.forEach((url) => URL.revokeObjectURL(url))
      voiceCache.current.clear()
    }
  }, [])
  useEffect(() => {
    if (!cloudTts && !cloudAsr) return
    const controller = new AbortController()
    voiceAvailability(controller.signal).then(setVoiceStatus).catch(() => {
      if (!controller.signal.aborted) setVoiceStatus(false)
    })
    return () => controller.abort()
  }, [cloudTts, cloudAsr])
  useEffect(() => {
    cancelVoice()
    voiceCache.current.forEach((url) => URL.revokeObjectURL(url))
    voiceCache.current.clear()
  }, [voiceSettings.tts, ttsKey])
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(id)
  }, [active])
  useEffect(() => {
    if (!started) return
    text.current = current.draft || ''
    type(current.draft || '')
    if (lastQuestionIndex.current !== v.index) {
      lastQuestionIndex.current = v.index
      if (sound) read()
    }
    scroll.current?.scrollTo(0, scroll.current.scrollHeight)
  }, [started, v.index])
  useEffect(() => {
    if (!active) return
    const id = setTimeout(() => save(draft(text.current)), 180)
    return () => clearTimeout(id)
  }, [answer, active, v.index])
  useEffect(() => {
    if (active && seconds % 10 === 0) save(draft(text.current))
  }, [seconds])
  useEffect(() => {
    if (!active || !mic || talk || utterance.current) return
    function wordsReceived(before: string, words: string, final: boolean) {
      clearTimeout(silence.current)
      const next = (before + ' ' + words).trim().slice(0, 4000)
      text.current = next
      type(next)
      if (
        autoSubmit.current && !submitting.current && final && next &&
        !/(稍等|等一下|让我想想|还没说完|hold on|one moment)[。,.，!！ ]*$/i.test(words)
      ) silence.current = window.setTimeout(() => complete.current(), 4500)
    }
    if (voiceSettings.asr !== 'browser') {
      if (!asrKey) {
        listen(false)
        notify(t('请在首页 AI 引擎设置中填写语音 API Key。', 'Enter the speech API key in the home AI engine settings.'))
        return
      }
      const before = text.current
      setConnecting(true)
      const input = recognize(
        voiceSettings.asr,
        asrKey,
        voiceSettings.asr === 'aliyun' ? voiceSettings.aliyunBaseUrl : undefined,
        () => capture({ audio: constraint('audio') }),
        (words, final) => wordsReceived(before, words, final),
        () => setConnecting(false),
        () => {
          setConnecting(false)
          listen(false)
          notify(t(
            '云端转写不可用，请检查麦克风权限和 API Key，或切换浏览器转写。',
            'Cloud transcription is unavailable. Check mic permissions and the API key, or switch to browser transcription.',
          ))
        },
      )
      cloudInput.current = input
      return stopInput
    }
    const w = window as Window & {
      SpeechRecognition?: new () => SpeechInput
      webkitSpeechRecognition?: new () => SpeechInput
    }
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition
    function fail() {
      listen(false)
      notify(
        t(
          '语音转写不可用，请检查麦克风权限与语音服务，或改用文字。',
          'Speech unavailable. Check microphone permissions or type instead.',
        ),
      )
    }
    if (!Speech) {
      fail()
      return
    }
    let restart = 0,
      cancel = false
    function begin() {
      if (cancel || !Speech) return
      const r = new Speech()
      const before = text.current
      recognition.current = r
      r.continuous = true
      r.interimResults = true
      r.lang = v.setup.en ? 'en-US' : 'zh-CN'
      r.onresult = (e) => {
        if (recognition.current !== r) return
        const parts = Array.from(e.results)
        const words = parts.map((x) => x[0].transcript).join(' ')
        wordsReceived(before, words, !!parts.at(-1)?.isFinal)
      }
      r.onerror = (e) => {
        if (recognition.current === r && e.error !== 'no-speech') {
          stopInput()
          fail()
        }
      }
      r.onend = () => {
        if (recognition.current === r && !cancel) restart = window.setTimeout(begin, 350)
      }
      try {
        r.start()
      } catch {
        fail()
      }
    }
    begin()
    return () => {
      cancel = true
      clearTimeout(restart)
      stopInput()
    }
  }, [active, mic, talk, voiceSettings.asr, voiceSettings.aliyunBaseUrl, asrKey, device.audio, v.index])
  const constraint = (kind: 'audio' | 'video') =>
    device[kind] ? { deviceId: { exact: device[kind] } } : true
  async function refresh() {
    try {
      options(await navigator.mediaDevices.enumerateDevices())
    } catch {
      notify(t('当前环境不支持设备枚举。', 'Cannot list devices.'))
    }
  }
  async function toggleVideo(isScreen = false) {
    const source = isScreen ? display : webcam,
      flag = isScreen ? sharing : camera,
      el = isScreen ? screen : video
    if (source.current) {
      stopRecord()
      halt(source.current)
      source.current = null
      flag(false)
      return
    }
    try {
      const stream = await (isScreen
        ? navigator.mediaDevices.getDisplayMedia({ video: true })
        : capture({ video: constraint('video') }))
      if (!alive.current || source.current) {
        halt(stream)
        return
      }
      source.current = stream
      if (el.current) el.current.srcObject = stream
      flag(true)
      stream.getVideoTracks()[0].onended = () => {
        if (source.current === stream) {
          stopRecord()
          source.current = null
          flag(false)
        }
      }
      refresh()
    } catch {
      notify(t('无法访问画面，请检查浏览器授权或设备。', 'Check device availability and permissions.'))
    }
  }
  function cancelTest() {
    micTest.current++
    halt(audio.current)
    audio.current = null
    test(false)
    meter(0)
  }
  async function checkMic() {
    if (testing) {
      cancelTest()
      return
    }
    const idTest = ++micTest.current
    test(true)
    let ctx: AudioContext | undefined,
      id = 0
    try {
      const stream = await capture({ audio: constraint('audio') })
      if (!alive.current || idTest !== micTest.current) {
        halt(stream)
        return
      }
      audio.current = stream
      refresh()
      ctx = new AudioContext()
      const analyser = ctx.createAnalyser(),
        buf = new Uint8Array(256)
      ctx.createMediaStreamSource(stream).connect(analyser)
      id = window.setInterval(() => {
        analyser.getByteTimeDomainData(buf)
        meter(Math.min(100, Math.max(...buf) - 128))
      }, 90)
      await new Promise((resolve) => setTimeout(resolve, 4000))
    } catch {
      notify(t('无法检测麦克风，请检查权限。', 'Check microphone access.'))
    } finally {
      clearInterval(id)
      ctx?.close()
      if (idTest === micTest.current) cancelTest()
    }
  }
  async function record() {
    if (rec) {
      stopRecord()
      return
    }
    const source = display.current || webcam.current
    if (!source || !window.MediaRecorder) {
      notify(
        t(
          '请先打开摄像头或共享屏幕，并使用支持录制的浏览器。',
          'Enable your camera or share a screen first.',
        ),
      )
      return
    }
    prepare(true)
    const id = ++captureId.current
    let voice: MediaStream | undefined
    try {
      if (includeAudio) voice = await capture({ audio: constraint('audio') })
      if (!alive.current || !source.active || id !== captureId.current) {
        halt(voice)
        return
      }
      const tracks = [...source.getVideoTracks(), ...(voice?.getAudioTracks() || [])]
      const r = new MediaRecorder(new MediaStream(tracks), { videoBitsPerSecond: 1100000 }),
        chunks: Blob[] = []
      const limit = setTimeout(
        () => {
          if (r.state === 'recording') r.stop()
        },
        30 * 60 * 1000,
      )
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        halt(voice)
        clearTimeout(limit)
        recording(false)
        const blob = new Blob(chunks, { type: r.mimeType })
        if (!blob.size) return
        const filename = 'practice-' + Date.now() + (r.mimeType.includes('mp4') ? '.mp4' : '.webm')
        addClip({ url: URL.createObjectURL(blob), filename, session: v.id })
        download(filename, blob)
      }
      r.start(1000)
      recorder.current = r
      recording(true)
    } catch {
      halt(voice)
      notify(t('录制失败，请检查浏览器支持和麦克风权限。', 'Check recording support and mic access.'))
    } finally {
      prepare(false)
    }
  }
  return (
    <main className="room">
      <audio ref={player} hidden />
      <section className="card stage stack">
        <div className="row">
          <h2>
            <span className="dot" />
            {v.setup.role || t('模拟面试', 'Mock interview')}
          </h2>
          <span className="timer">
            <Clock3 />
            {clock(seconds)}
          </span>
        </div>
        <div className="scene">
          <div className={talk ? 'bot talking' : 'bot'}>
            <img src="./coach.svg" alt="" />
            <b>
              {talk
                ? t('正在提问…', 'Speaking…')
                : mic && active
                  ? connecting
                    ? t('正在连接转写…', 'Connecting transcription…')
                    : t('正在聆听…', 'Listening…')
                  : t('AI 面试官', 'AI interviewer')}
            </b>
          </div>
          <video className="screen" hidden={!share} ref={screen} autoPlay muted playsInline />
          <video className="self" hidden={!cam} ref={video} autoPlay muted playsInline />
          <span className="name">
            {v.name || t('候选人', 'Candidate')}
            {rec ? ' ● REC' : ''}
          </span>
        </div>
        {rec && (
          <button className="danger" onClick={stopRecord}>
            <Circle />
            {t('停止录制并下载', 'Stop recording and save')}
          </button>
        )}
        <div className="tools">
          <button disabled={testing || finalizing} className={mic ? 'on' : ''} onClick={() => listen(!mic)}>
            {mic ? <Mic /> : <MicOff />}
            {t('麦克风', 'Mic')}
          </button>
          <button className={cam ? 'on' : ''} onClick={() => toggleVideo()}>
            {cam ? <Video /> : <VideoOff />}
            {t('摄像头', 'Camera')}
          </button>
          <button className={share ? 'on' : ''} onClick={() => toggleVideo(true)}>
            <MonitorUp />
            {t('共享屏幕', 'Share')}
          </button>
          <button
            className={sound ? 'on' : ''}
            onClick={() => {
              if (sound) cancelVoice()
              volume(!sound)
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
            {t('声音', 'Sound')}
          </button>
          <button
            onClick={() => {
              settingsOpen(!settings)
              refresh()
            }}
          >
            <Settings2 />
            {t('设备设置', 'Devices')}
          </button>
        </div>
        {(settings || !started) && (
          <div className="stack devices">
            <div className="row">
              {(['audio', 'video'] as const).map((kind) => (
                <label key={kind}>
                  {kind === 'video' ? t('摄像头', 'Camera') : t('检测麦克风', 'Test microphone')}
                  <select
                    value={device[kind]}
                    disabled={kind === 'video' ? cam : testing}
                    onFocus={refresh}
                    onChange={(e) => pick({ ...device, [kind]: e.target.value })}
                  >
                    <option value="">{t('系统默认', 'Default')}</option>
                    {devices
                      .filter((d) => d.kind === kind + 'input' && d.deviceId)
                      .map((d, i) => (
                        <option key={i} value={d.deviceId}>
                          {d.label || kind + (i + 1)}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="row">
              <button disabled={mic} onClick={checkMic} className="blue">
                <Mic />
                {testing ? t('停止检测', 'Stop test') : t('检测麦克风', 'Test mic')}
              </button>
              {testing && <progress max="100" value={level} />}
              <button disabled={preparing} onClick={record}>
                <Circle />
                {preparing
                  ? t('等待麦克风授权…', 'Waiting for permission…')
                  : rec
                    ? t('停止并下载', 'Stop & save')
                    : t('录制画面', 'Record video')}
              </button>
            </div>
            <small>
              {t('播报', 'TTS')} · {voiceProviderLabel(voiceSettings.tts)} / {t('转写', 'ASR')} · {voiceProviderLabel(voiceSettings.asr)}
            </small>
            {voiceProblem && <small role="status">{voiceProblem}</small>}
            <label className="check">
              <input
                type="checkbox"
                checked={includeAudio}
                disabled={rec || preparing}
                onChange={(e) => withAudio(e.target.checked)}
              />
              {t(
                '录制时包含麦克风声音（每段最长 30 分钟）',
                'Include mic audio in video (30 min per clip)',
              )}
            </label>
            <small>
              {cloudAsr
                ? t('云端转写会在答题时发送麦克风音频。画面保留在本机。', 'Cloud transcription sends microphone audio while answering. Video stays local.')
                : t('画面仅供本机预览或录制。浏览器转写使用系统默认麦克风，可能向语音服务发送音频。', 'Video stays local. Browser transcription uses the default mic and may send audio to its provider.')}
            </small>
          </div>
        )}
        {started && (
          <div className="row controls">
            <button
              disabled={finalizing}
              onClick={() => {
                stopInput()
                cancelVoice()
                pause(!paused)
              }}
            >
              {paused ? <Play /> : <Pause />}
              {paused ? t('继续', 'Resume') : t('暂停', 'Pause')}
            </button>
            <button
              disabled={finalizing}
              onClick={() => {
                save(draft(answer))
                leave()
              }}
            >
              {t('保存并退出', 'Save & exit')}
            </button>
            <button className="danger" disabled={!active || finalizing} onClick={() => send(true)}>
              <PhoneOff />
              {t('结束面试', 'Finish')}
            </button>
          </div>
        )}
      </section>
      <section className="card stack chat">
        {!started ? (
          <>
            <h2>{t('准备开始', 'Ready to start')}</h2>
            <p>
              {t(
                '可以先检查麦克风和摄像头。开始后将逐题朗读，支持语音转写或文字作答。',
                'Check devices or use text. Questions are read aloud when sound is enabled.',
              )}
            </p>
            <p>
              {t(
                '语音模式下，停顿约 4.5 秒自动提交。说“稍等”可继续思考，也可以关闭自动提交。',
                'Voice answers submit after 4.5 seconds of silence. Say “hold on” to wait or disable auto-submit.',
              )}
            </p>
            <button
              className="primary"
              onClick={() => {
                cancelTest()
                if (preparing) captureId.current++
                settingsOpen(false)
                if (sound) read()
                else cancelVoice()
                start(true)
              }}
            >
              <Play />
              {t('开始面试', 'Begin interview')}
            </button>
            <button onClick={leave}>{t('返回准备页', 'Back to setup')}</button>
          </>
        ) : (
          <>
            <div className="row">
              <h2>
                <MessageSquareText />
                {t('消息与字幕', 'Transcript')}
              </h2>
              <button
                title={t('导出问答', 'Export')}
                onClick={() =>
                  download(
                    'transcript.txt',
                    transcript({ ...v, turns: draft(answer).turns.slice(0, v.index + 1) }),
                  )
                }
              >
                <Download />
              </button>
            </div>
            <div className="log" ref={scroll}>
              {v.turns.slice(0, v.index + 1).map((turn, i) => (
                <div key={i}>
                  <small>
                    {turn.parent == null
                      ? 'Q ' + v.turns.slice(0, i + 1).filter((x) => x.parent == null).length
                      : t('追问', 'Follow-up')}
                  </small>
                  <p>{turn.q}</p>
                  {i < v.index && <p className="bubble">{turn.a || t('已跳过', 'Skipped')}</p>}
                </div>
              ))}
            </div>
            <div className="row">
              <b>
                {t('主问题', 'Question')} {main} / {v.setup.count}
              </b>
              <button className="blue" disabled={!active || finalizing} onClick={() => read()}>
                <RotateCcw />
                {t('重播当前题目', 'Replay')}
              </button>
            </div>
            <textarea
              aria-label={t('回答', 'Answer')}
              maxLength={4000}
              disabled={!active || finalizing}
              value={answer}
              onChange={(e) => {
                if (mic) {
                  stopInput()
                  listen(false)
                }
                type(e.target.value)
              }}
              placeholder={
                paused
                  ? t('面试已暂停', 'Paused')
                  : t('输入回答，或开启麦克风进行语音转写…', 'Type or enable your microphone…')
              }
            />
            <label className="check">
              <input type="checkbox" checked={auto} disabled={finalizing} onChange={(e) => {
                if (!e.target.checked) clearTimeout(silence.current)
                automatic(e.target.checked)
              }} />
              {t(
                '语音停顿后自动提交（说“稍等”可延迟）',
                'Auto-submit after silence. Say “hold on” to wait.',
              )}
            </label>
            <div className="row">
              <button disabled={!active || finalizing} onClick={() => send(false, true)}>
                <SkipForward />
                {t('跳过', 'Skip')}
              </button>
              <button className="primary" disabled={!active || finalizing || (!answer.trim() && !(cloudAsr && mic && !talk))} onClick={() => send()}>
                <Check />
                {finalizing ? t('正在完成转写…', 'Finishing transcription…') : t('我已回答完毕', 'Submit answer')}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
