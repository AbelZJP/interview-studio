import { useState, useRef, useEffect } from 'react'
import {
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  Link2,
  CloudUpload,
  FileText,
  FileUser,
  SlidersHorizontal,
  RotateCcw,
  ArrowRight,
  LockKeyhole,
  ClipboardCheck,
  Settings2,
  Cpu,
  Sparkles,
  LoaderCircle,
  FileUp,
  CheckCircle2,
  AlignLeft,
  Lightbulb,
} from 'lucide-react'
import { rounds, tr, sample, initial, type Setup } from './core'
import { type Engine, canUseTextModel, jdLink, offline, providers, readFile, readLink, testTextModel } from './services'

type FormProps = { s: Setup; set: (x: Setup) => void; notify: (v: string) => void }
function Material({
  s,
  set,
  notify,
  field,
  example,
}: { example?: () => void; field: 'jd' | 'cv' } & FormProps) {
  const jd = field === 'jd',
    t = tr(s.en)
  const [tab, select] = useState(jd || s[field] ? 'text' : 'file'),
    [busy, wait] = useState(false),
    [url, link] = useState(''),
    [linkFailed, setLinkFailed] = useState(false),
    [drag, hover] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const focusText = useRef(false)
  const latest = useRef(s)
  latest.current = s
  const tabs = jd ? ['text', 'link', 'file'] : ['file', 'text']
  const source = jdLink(url)
  const isBoss = source?.hostname === 'zhipin.com' || source?.hostname.endsWith('.zhipin.com')
  async function parse(file?: File) {
    if (busy) return
    if (!file) setLinkFailed(false)
    wait(true)
    try {
      const text = (await (file ? readFile(file, s.en) : readLink(url))).trim()
      if (!text) throw Error()
      set({ ...latest.current, [field]: text.slice(0, 16000) })
      select('text')
      notify(
        text.length > 16000
          ? t('已截取前 16000 字，请检查内容', 'Only the first 16000 characters were imported')
          : t('导入成功，请核对提取内容', 'Imported. Please verify the text.'),
      )
    } catch (e) {
      if (!file) {
        setLinkFailed(true)
        return
      }
      notify(
        e instanceof Error && /^(请上传|Select a file|暂不支持|Convert)/.test(e.message)
          ? e.message
          : t(
              '未提取到文字，请检查文件或粘贴文本。',
              'Unable to extract text. Check file, or paste text.',
            ),
      )
    } finally {
      wait(false)
    }
  }
  const title = jd ? t('岗位描述 JD', 'Job description') : t('个人简历', 'Resume')
  return (
    <section className="card material">
      <div className="row">
        <h2>
          {jd ? <FileText /> : <FileUser />}
          {title}
        </h2>
        <div className="segments tabs">
          {tabs.map((k) => (
            <button key={k} aria-pressed={tab === k} disabled={busy} onClick={() => select(k)}>
              {k === 'text' ? (
                <>
                  <AlignLeft />
                  {t('文本', 'Text')}
                </>
              ) : k === 'link' ? (
                <>
                  <Link2 />
                  {t('链接', 'URL')}
                </>
              ) : (
                <>
                  <FileUp />
                  {t('文件', 'File')}
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      {tab === 'text' ? (
        <div className="editor">
          <textarea
            maxLength={16000}
            aria-label={title}
            ref={(el) => {
              if (el && focusText.current) {
                focusText.current = false
                el.focus()
              }
            }}
            value={s[field]}
            onChange={(e) => set({ ...s, [field]: e.target.value })}
            placeholder={
              jd
                ? t(
                    '粘贴岗位职责、任职要求、加分项等内容…',
                    'Paste responsibilities, requirements and preferred skills…',
                  )
                : t('粘贴教育背景、工作经历、项目经验及技能…', 'Paste your resume…')
            }
          />
          {jd && (
            <button className="blue sample" onClick={example}>
              <FileText />
              {t('填入示例', 'Try example')}
            </button>
          )}
          <small>{s[field].length.toLocaleString()} / 16,000</small>
        </div>
      ) : tab === 'link' ? (
        <div className="editor link">
          <input
            value={url}
            aria-label={t('岗位链接', 'Job URL')}
            disabled={busy}
            onChange={(e) => {
              link(e.target.value)
              setLinkFailed(false)
            }}
            type="url"
            placeholder="https://…"
          />
          <button className="secondary" disabled={busy || !source} onClick={() => parse()}>
            {busy ? <LoaderCircle /> : <Link2 />}
            {t('读取岗位链接', 'Import link')}
          </button>
          <small role="status">
            {linkFailed
              ? t(
                  '未能读取页面。网站可能限制跨域访问、需要登录，或未返回岗位正文。',
                  'Could not read this page. The site may block cross-origin requests, require login, or omit the job text.',
                )
              : isBoss
                ? t(
                    'BOSS 直聘链接若读取失败，可以从原页复制岗位职责和任职要求，或上传截图。',
                    'If the BOSS Zhipin link fails, copy the job description from the original page or upload a screenshot.',
                  )
                : t(
                    '输入允许跨域读取的 HTTPS 岗位链接。',
                    'Enter an HTTPS job URL that allows cross-origin access.',
                  )}
          </small>
          {source && (isBoss || linkFailed) && (
            <div className="link-actions">
              <a className="blue" href={source.href} target="_blank" rel="noopener noreferrer">
                {t('打开原网页', 'Open original page')}
              </a>
              <button
                className="blue"
                disabled={busy}
                onClick={() => {
                  focusText.current = true
                  select('text')
                }}
              >
                {t('粘贴岗位正文', 'Paste job description')}
              </button>
              <button className="blue" disabled={busy} onClick={() => select('file')}>
                {t('上传截图', 'Upload screenshot')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <input
            hidden
            type="file"
            ref={upload}
            accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) parse(file)
              e.target.value = ''
            }}
          />
          <button
            disabled={busy}
            className={'drop ' + (drag ? 'drag' : '')}
            onClick={() => upload.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              hover(true)
            }}
            onDragLeave={() => hover(false)}
            onDrop={(e) => {
              e.preventDefault()
              hover(false)
              const f = e.dataTransfer.files[0]
              if (f) parse(f)
            }}
          >
            {busy ? (
              <>
                <LoaderCircle />
                {t('正在本机提取文字…', 'Reading file locally…')}
              </>
            ) : (
              <>
                <span className="cloud">
                  <CloudUpload />
                </span>
                <strong>
                  <b>{t('点击上传', 'Choose a file')}</b>
                  {t(' 或将文件拖拽至此', ' or drop it here')}
                </strong>
                <small>
                  {t('支持 PDF、DOCX、图片、TXT、Markdown', 'PDF, DOCX, images, TXT, Markdown')} · ≤ 10
                  MB
                </small>
                {s[field] && <b>{t('已有内容，上传将替换', 'Upload to replace current text')}</b>}
              </>
            )}
          </button>
        </>
      )}
    </section>
  )
}
export function EnginePanel({
  engine,
  reuse,
  save,
  en,
}: {
  engine: Engine
  reuse?: Engine
  save: (e: Engine) => void
  en: boolean
}) {
  const [e, setEngine] = useState(engine),
    t = tr(en),
    local = e.provider === 'Local',
    ready = canUseTextModel(e)
  const [testing, setTesting] = useState(false)
  const [testMessage, setTestMessage] = useState('')
  const connection = useRef<AbortController | null>(null)
  useEffect(() => () => connection.current?.abort(), [])

  function patch(next: Engine) {
    connection.current?.abort()
    connection.current = null
    setTesting(false)
    setTestMessage('')
    setEngine(next)
  }

  async function testConnection() {
    if (!ready || connection.current) return
    const controller = new AbortController()
    connection.current = controller
    setTesting(true)
    setTestMessage(t('正在测试模型连通性…', 'Testing model connectivity…'))
    const message = await testTextModel(e, en, controller.signal)
    if (controller.signal.aborted) return
    connection.current = null
    setTesting(false)
    setTestMessage(message)
  }

  return (
    <div className="stack">
      {reuse && reuse.provider !== 'Local' && (
        <button type="button" className="secondary" onClick={() => patch(reuse)}>
          {t('复用首页模型', 'Use home model')} · {reuse.model}
        </button>
      )}
      <label>
        {t('模型供应商', 'Provider')}
        <select
          value={e.provider}
          onChange={(ev) => {
            const p = ev.target.value
            patch(
              p === 'Local'
                ? offline
                : { provider: p, url: providers[p][0], model: providers[p][1], key: '' },
            )
          }}
        >
          {(local || reuse) && (
            <option value="Local" disabled={!reuse}>
              {reuse ? t('本机 Ollama', 'Local Ollama') : t('请选择文字模型', 'Select a text model')}
            </option>
          )}
          {Object.keys(providers).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      {local ? (
        <p>
          {t(
            reuse
              ? '使用本机 Ollama 逐题分析，无需 API Key。'
              : '选择文字模型后，才能根据岗位 JD 和简历生成面试题。',
            reuse
              ? 'Answer review uses local Ollama. No API key required.'
              : 'Select a text model to generate questions from the job description and resume.',
          )}
        </p>
      ) : (
        <>
          <label>
            {t('模型名称', 'Model')}
            <input value={e.model} onChange={(v) => patch({ ...e, model: v.target.value })} />
          </label>
          <label>
            {t('完整 API 地址', 'Full endpoint')}
            <input
              type="url"
              value={e.url}
              onChange={(v) => patch({ ...e, url: v.target.value, key: '' })}
            />
          </label>
          <label>
            API Key
            <input
              type="password"
              autoComplete="off"
              value={e.key}
              onChange={(v) => patch({ ...e, key: v.target.value })}
            />
          </label>
          <p>
            {t(
              '材料与回答将直接发送到上述地址，可能产生费用。请确认地址可信，使用临时密钥。Key 仅保留在当前页面内存中，刷新即清除。',
              'Materials and answers go to this endpoint and may incur charges. Use a trusted URL and temporary key. Key cleared on reload.',
            )}
          </p>
        </>
      )}
      <div className="row">
        {(!local || !reuse) && (
          <button type="button" className="secondary" disabled={!ready || testing} onClick={testConnection}>
            {testing ? <LoaderCircle aria-hidden="true" /> : null}
            {t('测试连通性', 'Test connection')}
          </button>
        )}
        <button type="button" className="primary" disabled={local ? !reuse : !ready} onClick={() => save(e)}>
          {t('保存设置', 'Save settings')}
        </button>
      </div>
      <small role="status">{testMessage}</small>
    </div>
  )
}
type Props = FormProps & { engine: Engine; config: () => void; start: () => void }
export function Preparation({ s, set, notify, engine, config, start }: Props) {
  const t = tr(s.en),
    modelReady = canUseTextModel(engine)
  const replace = (data: Setup) => {
    if (
      (s.company || s.role || s.jd || s.cv) &&
      !confirm(
        t(
          '替换当前输入？已保存的历史会话不受影响。',
          'Replace current inputs? Saved sessions are unaffected.',
        ),
      )
    )
      return false
    set(data)
    return true
  }
  const [rev, reload] = useState(0)
  const presets = (data: Setup) => {
    if (replace(data)) reload(rev + 1)
  }
  const done = [s.jd, s.cv].filter((v) => v.trim()).length
  const ready = done === 2 && modelReady
  return (
    <main className="grid">
      <section className="card setup">
        <div className="row">
          <h2>
            <SlidersHorizontal />
            {t('面试设置', 'Setup')}
          </h2>
          <button
            className="icon"
            title={t('重置', 'Reset')}
            onClick={() => presets({ ...initial, en: s.en })}
          >
            <RotateCcw />
          </button>
        </div>
        <label>
          {t('目标公司', 'Company')}
          <span className="input">
            <Building2 />
            <input
              maxLength={70}
              value={s.company}
              onChange={(e) => set({ ...s, company: e.target.value })}
              placeholder={t('例如：字节跳动、腾讯', 'e.g. Microsoft')}
            />
          </span>
        </label>
        <label>
          {t('目标岗位', 'Role')}
          <span className="input">
            <BriefcaseBusiness />
            <input
              maxLength={90}
              value={s.role}
              onChange={(e) => set({ ...s, role: e.target.value })}
              placeholder={t('例如：后端开发工程师', 'e.g. Backend Engineer')}
            />
          </span>
        </label>
        <div>
          <h4>{t('面试轮次', 'Interview round')}</h4>
          <div className="segments">
            {rounds(s.en).map((r, i) => (
              <button key={i} aria-pressed={i === s.round} onClick={() => set({ ...s, round: i })}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="modes">
          <h4>{t('训练模式', 'Practice options')}</h4>
          <button
            className="toggle" role="switch" aria-checked={s.follow !== 'off'}
            onClick={() => set({ ...s, follow: s.follow === 'off' ? 'each' : 'off' })}
          >
            {t('自动追问', 'Follow-up questions')}
            <i />
          </button>
          <button
            className="toggle" role="switch" aria-checked={s.salary}
            onClick={() => set({ ...s, salary: !s.salary })}
          >
            {t('谈薪话术', 'Salary negotiation')}
            <i />
          </button>
        </div>
        <div className="engine">
          <div className="row">
            <h4>
              <Cpu /> {t('AI 引擎', 'AI engine')}
            </h4>
            <button onClick={config} className="blue">
              <Settings2 />
              {t('配置', 'Settings')}
            </button>
          </div>
          <button onClick={config} className="engine-button">
            <span className="dot" />
            {modelReady ? engine.provider + ' · ' + engine.model : t('配置文字模型', 'Configure text model')}
            <ChevronRight />
          </button>
        </div>
      </section>
      <div className="materials" key={rev}>
        <Material {...{ s, set, notify }} field="jd" example={() => presets(sample(s.en))} />
        <Material {...{ s, set, notify }} field="cv" />
      </div>
      <section className="card overview">
        <div className="row">
          <h2>
            <ClipboardCheck />
            {t('准备概览', 'Overview')}
          </h2>
          <span className={'badge ' + (ready ? 'ready' : '')}>
            {ready ? t('已就绪', 'Ready') : done === 2 ? t('待配置模型', 'Model needed') : t('待添加材料', 'Materials needed')}
          </span>
        </div>
        <div className="hero">
          <img src="./coach.svg" alt="" />
        </div>
        <div className="checklist">
          {[t('岗位描述 JD', 'Job description'), t('个人简历', 'Resume')].map((x, i) => (
            <div className="row" key={i}>
              {[s.jd, s.cv][i].trim() ? <CheckCircle2 className="green" /> : <span className="ring" />}
              {x}
              <small>{[s.jd, s.cv][i].trim() ? t('已添加', 'Added') : t('待添加', 'Missing')}</small>
            </div>
          ))}
        </div>
        <div className="tip">
          <Lightbulb />
          <p>
            {t('补齐岗位 JD 和简历后，文字模型会围绕具体岗位要求和简历经历生成 6–10 道主问题。', 'Add the job description and resume to generate 6–10 questions about specific requirements and experience.')}
          </p>
        </div>
        <button className="primary start" onClick={start}>
          <Sparkles />
          {t('生成面试题', 'Generate questions')}
          <ArrowRight />
        </button>
        <small className="privacy">
          <LockKeyhole />
          {!modelReady
            ? t('面试资料仅保存在本机', 'Materials stored on this device')
            : t('材料将发送至所选模型', 'Materials sent to provider')}
        </small>
      </section>
    </main>
  )
}
