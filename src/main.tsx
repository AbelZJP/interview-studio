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
  randomQuestionCount,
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
  canUseTextModel,
  createPlan,
  followup,
  clock,
} from './services'
import { InterviewPlanError } from './interview-plan'
import { reviewSession, type ReviewProgress } from './review'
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
  const [reviewing, setReviewing] = useState<ReviewProgress | null>(null)
  const [reviewError, setReviewError] = useState('')
  const running = useRef<AbortController | null>(null)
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
    if (!s.jd.trim() || !s.cv.trim()) {
      notify(
        t(
          '请先添加岗位描述 JD 和个人简历。',
          'Add both the job description and your resume first.',
        ),
      )
      return
    }
    if (!canUseTextModel(homeEngine)) {
      setEngineTab('text')
      show('engine')
      return
    }
    wait(t('正在分析材料并生成面试题…', 'Preparing questions…'))
    try {
      const setup = { ...s, count: randomQuestionCount() }
      const previous = list.find(({ mode, setup: old }) =>
        mode !== 'Local' && old.jd === setup.jd && old.cv === setup.cv && old.role === setup.role &&
        old.company === setup.company && old.round === setup.round && old.en === setup.en,
      )
      const plan = await createPlan(homeEngine, setup, previous?.plan.questions)
      setup.count = plan.questions.length
      setInterviewOverride(null)
      set(setup)
      save({
        id: crypto.randomUUID(),
        at: Date.now(),
        seconds: 0,
        setup,
        name: session?.name || '',
        mode: homeEngine.provider,
        plan,
        turns: plan.questions.map((q) => ({ q })),
        index: 0,
      })
      page(1)
    } catch (error) {
      notify(
        error instanceof InterviewPlanError
          ? {
              format: t('模型重试后仍未返回完整题目，请重试或更换文字模型。', 'The model still returned an incomplete response. Retry or choose another text model.'),
              truncated: t('模型两次达到生成 token 上限，题目正文被截断。请换用支持更长输出的文字模型。', 'The model hit its output token limit twice and cut off the questions. Choose a text model with a longer output limit.'),
              count: t('模型重试后返回的题数仍不在 6–10 道之间，请重试。', 'The model still returned fewer than 6 or more than 10 questions. Please retry.'),
              duplicate: t('模型重试后仍返回了重复题目，请重试。', 'The model still returned duplicate questions. Please retry.'),
              evidence: t('模型重试后仍缺少有效的 JD 或简历出题依据，请重试或更换文字模型。', 'The model still did not ground the questions in the job description or resume. Retry or choose another text model.'),
            }[error.reason]
          : t('模型出题失败，请检查模型名称、密钥、接口地址和跨域设置。', 'Generation failed. Check the model name, key, endpoint and CORS settings.'),
      )
    } finally {
      wait('')
    }
  }
  const reviewEngine = reviewOverride ?? engine
  const reviewLocal = reviewEngine.provider === 'Local'
  const canReview = reviewLocal ? isLoopback : canUseTextModel(reviewEngine)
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
        (report, progress) => {
          setReviewing(progress)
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
    if (canReview && (!local || autoReview) && v.turns.length) void analyze(completed)
  }
  async function submit(v: Session, a: string, end = false) {
    if (busy) return
    const current = v.turns[v.index]
    if (end) {
      const next = a ? advance(v, a, '') : v
      return finish({ ...next, turns: next.turns.slice(0, next.index) })
    }
    let follow = ''
    if (a && current.parent == null && v.setup.follow !== 'off' && canUseTextModel(engine)) {
      wait(t('正在分析回答…', 'Reviewing answer…'))
      try {
        follow = await followup(engine, v, a)
      } catch {
        notify(t('模型暂时不可用，已保存回答并跳过本题追问。', 'The model is unavailable. Your answer was saved without a follow-up.'))
      } finally {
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
            '已恢复原题。继续使用模型追问前，请确认文字模型配置。',
            'Saved questions restored. Confirm your text model settings to enable follow-ups.',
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
                {[v.plan.match === null ? '—' : v.plan.match + '%', v.plan.questions.length, v.plan.questions.length * 3 + ' min'].map(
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
              {v.plan.insights.length > 0 && <h3>{t('匹配与备战建议', 'Preparation tips')}</h3>}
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
                    const setup = { ...v.setup, follow: e.target.value as Setup['follow'] }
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
                {local ? t('配置文字模型', 'Configure text model') : engine.provider}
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
                    '结束后每题独立生成参考答案，已作答的题另生成点评，并汇总本场表现。按模型服务计费。',
                    'After the interview, the model generates a reference answer for each question and separately reviews submitted answers. Provider charges may apply.',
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
              engine={homeEngine}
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
