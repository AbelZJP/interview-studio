import { useState, useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  History,
  Languages,
  X,
  Trash2,
  Check,
  LoaderCircle,
  ChevronRight,
  Plus,
  ArrowRight,
  BookOpen,
  RotateCw,
  Monitor,
  FileText,
} from 'lucide-react'
import {
  type Session,
  type Setup,
  tr,
  initial,
  rounds,
  localPlan,
  probe,
  advance,
  evaluate,
} from './core'
import {
  type Engine,
  type Recording,
  offline,
  requestReview,
  isLoopback,
  localReviewer,
  createPlan,
  followup,
  clock,
} from './services'
import { reviewSession } from './review'
import { EnginePanel, Preparation } from './Setup'
import { Room } from './Room'
import { Report } from './Report'
import { defaultVoiceSettings, restoreVoiceSettings, type VoiceKeys } from './speech'
import { VoicePanel } from './VoicePanel'
import { resolveAliyunVoiceOrigin } from './voice-endpoints'
import './style.css'

function load<T>(key: string, def: T): T {
  try {
    return JSON.parse(localStorage.getItem('prep:' + key) ?? 'null') ?? def
  } catch {
    return def
  }
}
function Modal({ name, close, children }: { name: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={name}>
      <div className="row">
        <h2>{name}</h2>
        <button className="icon" onClick={close} aria-label="Close">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
function App() {
  const [s, set] = useState(() => load<Setup>('setup', initial))
  const [homeEngine, configure] = useState<Engine>(() => load('engine', offline))
  const [interviewOverride, setInterviewOverride] = useState<Engine | null>(null)
  const [reviewOverride, setReviewOverride] = useState<Engine | null>(null)
  const [voiceSettings, setVoiceSettings] = useState(() => restoreVoiceSettings(load('voice', defaultVoiceSettings)))
  const [voiceKeys, setVoiceKeys] = useState<VoiceKeys>({ aliyun: '', volc: '' })
  const [engineTab, setEngineTab] = useState<'text' | 'voice'>('text')
  const [list, history] = useState<Session[]>(() => load('history', []))
  const [clips, recordings] = useState<Recording[]>([])
  const [session, select] = useState<Session | null>(null)
  const [step, page] = useState(0),
    [modal, show] = useState(''),
    [busy, wait] = useState(''),
    [toast, notify] = useState('')
  const [autoReview, enableReview] = useState(() => load('autoReview', true))
  const [reviewing, setReviewing] = useState<number | null>(null)
  const [reviewError, setReviewError] = useState('')
  const running = useRef<AbortController | null>(null)
  const [variant, vary] = useState(0)
  const engine = interviewOverride ?? homeEngine
  const homeAliyunBase = homeEngine.provider === 'Qwen' && homeEngine.key
    ? resolveAliyunVoiceOrigin(homeEngine.url.replace(/\/chat\/completions\/?$/, ''))
    : null
  const t = tr(s.en),
    local = engine.provider === 'Local'
  const active = list.find((x) => !x.report)
  const close = () => {
    show('')
    setEngineTab('text')
  }
  const title = (v: Session) =>
    [v.setup.company, v.setup.role, rounds(v.setup.en)[v.setup.round]].filter(Boolean).join(' · ')
  useEffect(() => {
    document.documentElement.lang = s.en ? 'en' : 'zh-CN'
  }, [s.en])
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => notify(''), 5000)
      return () => clearTimeout(id)
    }
  }, [toast])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])
  function store(key: string, data: unknown) {
    try {
      localStorage.setItem('prep:' + key, JSON.stringify(data))
    } catch {
      notify(t('本机存储空间不足或被禁用，进度未保存。', 'Storage unavailable. Progress not saved.'))
    }
  }
  useEffect(() => { store('voice', voiceSettings) }, [voiceSettings])
  useEffect(() => {
    store('setup', s)
  }, [s])
  useEffect(() => {
    store('history', list)
  }, [list])
  function save(v: Session) {
    select(v)
    history((prev) => [v, ...prev.filter((x) => x.id !== v.id)])
  }
  async function generate() {
    if (busy) return
    notify('')
    if (![s.company, s.role, s.jd, s.cv].some((x) => x.trim())) {
      notify(
        t(
          '请先填写目标岗位或添加材料，也可以填入示例。',
          'Enter a role or materials, or try the example.',
        ),
      )
      return
    }
    if (!local && engine.provider !== 'Custom' && !engine.key) {
      show('engine')
      return
    }
    wait(t('正在分析材料并生成面试题…', 'Preparing questions…'))
    try {
      const plan = local ? localPlan(s, variant) : await createPlan(engine, s)
      vary(variant + 1)
      save({
        id: crypto.randomUUID(),
        at: Date.now(),
        seconds: 0,
        setup: s,
        name: session?.name || '',
        mode: engine.provider,
        plan,
        turns: plan.questions.map((q) => ({ q })),
        index: 0,
      })
      page(1)
    } catch {
      notify(
        t(
          '模型出题失败，请检查密钥、地址、跨域设置或切换本地模拟。',
          'Generation failed. Check API settings or switch to local practice.',
        ),
      )
    } finally {
      wait('')
    }
  }
  const reviewEngine = reviewOverride ?? engine
  const reviewLocal = reviewEngine.provider === 'Local'
  const canReview = reviewLocal ? isLoopback : !!reviewEngine.key || reviewEngine.provider === 'Custom'
  const reviewer = reviewLocal ? localReviewer : reviewEngine.model
  function cancelReview() {
    running.current?.abort()
    running.current = null
    setReviewing(null)
    setReviewError('')
  }
  async function analyze(v: Session) {
    if (!v.report || running.current || !canReview) return
    const controller = new AbortController()
    running.current = controller
    setReviewError('')
    try {
      await reviewSession(
        v,
        reviewer,
        (req) => requestReview(reviewEngine, v.setup, req, controller.signal),
        controller.signal,
        (report, index) => {
          setReviewing(index)
          if (report !== v.report) save({ ...v, report })
        },
      )
    } catch (error) {
      if (!controller.signal.aborted) {
        const failed = error instanceof TypeError || error instanceof DOMException
        setReviewError(
          failed
            ? reviewLocal
              ? t(
                  '本机模型连接失败，请检查 Ollama 服务和模型。',
                  'Check Ollama and the installed model.',
                )
              : t(
                  '模型请求失败，请检查接口地址、密钥、额度或超时。',
                  'Check endpoint, key, quota and timeout.',
                )
            : t(
                '部分模型输出格式不完整。已保留成功的内容，可重试。',
                'Some results are incomplete. Saved reviews are retained.',
              ),
        )
      }
    } finally {
      if (running.current === controller) {
        running.current = null
        setReviewing(null)
      }
    }
  }
  function finish(v: Session) {
    const completed = { ...v, pending: false, report: evaluate(v) }
    save(completed)
    page(3)
    if (canReview && (!local || autoReview) && v.turns.some((x) => x.a?.trim())) void analyze(completed)
  }
  async function submit(v: Session, a: string, end = false) {
    if (busy) return
    const current = v.turns[v.index]
    if (end) {
      const next = a ? advance(v, a, '') : v
      return finish({ ...next, turns: next.turns.slice(0, next.index) })
    }
    let follow = ''
    if (a && current.parent == null && v.setup.follow !== 'off') {
      follow = probe(a, s.en)
      if (v.setup.salary && current.q === v.plan.questions.at(-1))
        follow = t(
          '如果基本工资无法调整，你还希望协商哪些条件？你会怎样表达？',
          'If the base salary is fixed, which other terms would you negotiate and how?',
        )
      if (!local) {
        wait(t('正在分析回答…', 'Reviewing answer…'))
        try {
          follow = await followup(engine, v, a)
        } catch {
          notify(t('模型不可用，本题采用本地追问。', 'Using local follow-up.'))
        }
        wait('')
      }
    }
    const next = advance(v, a, follow)
    if (next.index >= next.turns.length) return finish(next)
    save(next)
  }
  function open(v: Session) {
    cancelReview()
    setReviewOverride(null)
    setInterviewOverride(v.report ? null : offline)
    set(v.setup)
    select(v)
    close()
    if (!v.report && !v.pending) {
      if (v.mode !== 'Local')
        notify(
          tr(v.setup.en)(
            '已切回本地模式，可重新配置模型。',
            'Local mode restored. Reconnect your provider if needed.',
          ),
        )
    }
    if (v.pending) {
      save({ ...v, pending: false, report: evaluate(v) })
      page(3)
    } else page(v.report ? 3 : 1)
  }
  function home() {
    cancelReview()
    setReviewOverride(null)
    setInterviewOverride(null)
    page(0)
    select(null)
    close()
  }
  const steps = [
    t('输入材料', 'Materials'),
    t('生成面试', 'Prepare'),
    t('模拟面试', 'Interview'),
    t('面试报告', 'Report'),
  ]
  const v = session
  return (
    <>
      <header>
        <div className="nav">
          <div className="logo">
            <img src="./wave.svg" alt="" />
            {t('AI 模拟面试官', 'Interview Studio')}
          </div>
          <nav>
            {steps.map((label, i) => (
              <div key={label} className={i === step ? 'current' : i < step ? 'passed' : ''}>
                <span>{i < step ? <Check /> : i + 1}</span>
                {label}
              </div>
            ))}
          </nav>
          <div className="actions">
            {step === 0 && (
              <button onClick={() => set({ ...s, en: !s.en })}>
                <Languages />
                {t('English', '中文')}
              </button>
            )}
            {step !== 2 && (
              <button
                onClick={() => {
                  cancelReview()
                  show('history')
                }}
              >
                <History />
                {t('历史记录', 'History')}
              </button>
            )}
            {step !== 0 && (
              <button onClick={() => show('docs')}>
                <BookOpen />
                {t('查阅材料', 'Materials')}
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="shell">
        {step === 0 && (
          <>
            {active && (
              <div className="resume row">
                <span>
                  {t('未完成的面试', 'In progress')} · {title(active)}
                </span>
                <button onClick={() => open(active)}>
                  {t('继续面试', 'Resume')}
                  <ArrowRight />
                </button>
              </div>
            )}
            <Preparation
              {...{ s, set, notify }}
              engine={homeEngine}
              start={generate}
              config={() => show('engine')}
            />
          </>
        )}
        {v && step === 1 && (
          <main className="plan">
            <section className="card stack">
              <div className="row">
                <h2>
                  <FileText />
                  {t('面试匹配分析', 'Match analysis')}
                </h2>
                <button className="blue" onClick={home}>
                  {t('编辑材料', 'Edit materials')}
                </button>
              </div>
              <h1>{title(v)}</h1>
              <div className="metrics">
                {[v.plan.match === null ? '—' : v.plan.match + '%', s.count, s.count * 3 + ' min'].map(
                  (x, i) => (
                    <div key={i}>
                      <strong>{x}</strong>
                      <small>
                        {
                          [
                            t('JD 匹配度', 'JD match'),
                            t('主问题', 'Questions'),
                            t('预计时长', 'Estimate'),
                          ][i]
                        }
                      </small>
                    </div>
                  ),
                )}
              </div>
              <h3>{t('匹配与备战建议', 'Preparation tips')}</h3>
              {v.plan.insights.map((x, i) => (
                <div className="insight" key={i}>
                  <Check />
                  <p>{x}</p>
                </div>
              ))}
              <details>
                <summary>{t('预览面试题', 'Preview questions')}</summary>
                <ol>
                  {v.plan.questions.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </details>
              <button
                className="blue"
                onClick={() => {
                  if (
                    confirm(
                      t(
                        '生成一场新面试？原有进度保留在历史记录。',
                        'Regenerate? This session remains in history.',
                      ),
                    )
                  )
                    generate()
                }}
              >
                <RotateCw />
                {t('重新生成', 'Regenerate')}
              </button>
            </section>
            <section className="card stack">
              <h2>
                <Monitor />
                {t('入场准备', 'Get ready')}
              </h2>
              <label>
                {t('你的称呼（选填）', 'Name (optional)')}
                <input
                  maxLength={50}
                  value={v.name}
                  onChange={(e) => save({ ...v, name: e.target.value })}
                  placeholder={t('候选人', 'Candidate')}
                />
              </label>
              <label>
                {t('追问方式', 'Follow-up mode')}
                <select
                  value={s.follow}
                  onChange={(e) => {
                    const setup = { ...s, follow: e.target.value as Setup['follow'] }
                    set(setup)
                    save({ ...v, setup })
                  }}
                >
                  <option value="each">{t('每题回答后适时追问', 'After each answer')}</option>
                  <option value="end">{t('主问题结束后统一追问', 'After all main questions')}</option>
                  <option value="off">{t('不追问', 'Off')}</option>
                </select>
              </label>
              <button className="engine-button" onClick={() => show('engine')}>
                {local ? t('本地模拟', 'Local practice') : engine.provider}
                <ChevronRight />
              </button>
              {local && isLoopback && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={autoReview}
                    onChange={(e) => {
                      enableReview(e.target.checked)
                      store('autoReview', e.target.checked)
                    }}
                  />
                  {t('结束后用本机大模型逐题分析', 'Review answers locally with Ollama')} ·{' '}
                  {localReviewer}
                </label>
              )}
              {!local && (
                <small>
                  {t(
                    '结束后每条回答单独分析，另生成一次综合评价，按模型服务计费。',
                    'One review per answer and one overall assessment. Provider charges may apply.',
                  )}
                </small>
              )}
              <p>
                {t(
                  '进入后可检查设备、开启语音和摄像头，也可直接打字作答。系统会自动保存面试进度。',
                  'Check devices in the room or type your answers. Progress is saved automatically.',
                )}
              </p>
              <button
                className="primary"
                onClick={() => {
                  if (!local && !engine.key && engine.provider !== 'Custom') show('engine')
                  else page(2)
                }}
              >
                {v.index ? t('继续面试', 'Resume') : t('进入面试', 'Enter interview')}
                <ArrowRight />
              </button>
            </section>
          </main>
        )}
        {v && step === 2 && !v.pending && (
          <Room
            addClip={(clip) => recordings((prev) => [...prev, clip])}
            {...{ v, save, submit, notify }}
            voiceSettings={voiceSettings}
            voiceKeys={voiceKeys}
            busy={!!busy}
            leave={home}
          />
        )}
        {v && step === 3 && (
          <Report
            clips={clips.filter((c) => c.session === v.id)}
            v={v}
            home={home}
            reviewer={reviewer}
            local={reviewLocal}
            canReview={canReview}
            reviewing={reviewing}
            error={reviewError}
            cancel={cancelReview}
            analyze={() => void analyze(v)}
            config={() => show('review-engine')}
          />
        )}
      </div>
      {modal === 'engine' && (
        <Modal name={t('AI 引擎设置', 'AI engine')} close={close}>
          <div className="segments engine-tabs" role="group" aria-label={t('引擎类型', 'Engine type')}>
            <button aria-pressed={engineTab === 'text'} onClick={() => setEngineTab('text')}>
              {t('文字模型', 'Text models')}
            </button>
            <button aria-pressed={engineTab === 'voice'} onClick={() => setEngineTab('voice')}>
              {t('语音模型', 'Speech models')}
            </button>
          </div>
          <div hidden={engineTab !== 'text'}>
            <EnginePanel
              engine={engine}
              en={s.en}
              save={(e) => {
                setInterviewOverride(null)
                configure(e)
                store('engine', { ...e, key: '' })
                close()
              }}
            />
          </div>
          <div hidden={engineTab !== 'voice'}>
            <VoicePanel
              active={engineTab === 'voice'}
              en={s.en}
              settings={voiceSettings}
              keys={voiceKeys}
              homeAliyun={homeAliyunBase ? { key: homeEngine.key, baseUrl: homeAliyunBase } : null}
              save={(settings, keys) => {
                setVoiceSettings(settings)
                setVoiceKeys(keys)
                close()
              }}
            />
          </div>
        </Modal>
      )}
      {modal === 'review-engine' && (
        <Modal name={t('逐题分析模型', 'Answer review model')} close={close}>
          <EnginePanel
            engine={reviewEngine}
            reuse={homeEngine}
            en={s.en}
            save={(e) => {
              setReviewOverride(e)
              setReviewError('')
              close()
            }}
          />
        </Modal>
      )}
      {modal === 'history' && (
        <Modal name={t('历史会话', 'History')} close={close}>
          <div className="stack">
            <p>
              {t(
                '仅保存在当前浏览器。删除会话也会清除该会话的材料与报告。',
                'Saved in this browser. Deleting a session removes its materials and report.',
              )}
            </p>
            {!list.length && <h3>{t('暂无面试记录', 'No sessions yet')}</h3>}
            {list.map((item) => (
              <div className="history row" key={item.id}>
                <button onClick={() => open(item)}>
                  <strong>{title(item)}</strong>
                  <small>
                    {new Date(item.at).toLocaleString()} · {clock(item.seconds)} ·{' '}
                    {item.report ? t('查看报告', 'Report') : t('继续', 'Resume')}
                  </small>
                </button>
                <button
                  className="icon"
                  aria-label={t('删除', 'Delete')}
                  onClick={() => {
                    if (confirm(t('确认永久删除此会话？', 'Permanently delete session?'))) {
                      history(list.filter((x) => x.id !== item.id))
                      clips
                        .filter((c) => c.session === item.id)
                        .forEach((c) => URL.revokeObjectURL(c.url))
                      recordings(clips.filter((c) => c.session !== item.id))
                      if (v?.id === item.id) home()
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <button
              className="primary"
              onClick={() => {
                set({ ...initial, en: s.en })
                home()
              }}
            >
              <Plus />
              {t('新建会话', 'New session')}
            </button>
          </div>
        </Modal>
      )}
      {modal === 'docs' && v && (
        <Modal name={t('材料查阅', 'Materials')} close={close}>
          <div className="stack">
            <h3>{title(v)}</h3>
            <p>{v.plan.insights.join('\n')}</p>
            <h3>JD</h3>
            <p>{s.jd || '—'}</p>
            <h3>{t('个人简历', 'Resume')}</h3>
            <p>{s.cv || '—'}</p>
          </div>
        </Modal>
      )}
      {busy && (
        <div className="busy" role="status">
          <LoaderCircle />
          {busy}
        </div>
      )}
      {toast && (
        <div className="toast" role="alert" onClick={() => notify('')}>
          {toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
