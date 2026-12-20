import {
  Sparkles,
  CircleCheck,
  Lightbulb,
  Quote,
  FileDown,
  Printer,
  RefreshCcw,
  ChartNoAxesCombined,
  MessagesSquare,
} from 'lucide-react'
import { dimensions, rounds, tr, type Session } from './core'
import { clock, download, transcript, type Recording } from './services'
import type { ReviewProgress } from './review'
type ReportProps = {
  clips: Recording[]
  v: Session
  home: () => void
  reviewer: string
  local: boolean
  canReview: boolean
  reviewing: ReviewProgress | null
  error: string
  cancel: () => void
  analyze: () => void
  config: () => void
}
export function Report({
  v,
  home,
  clips,
  reviewer,
  local,
  canReview,
  reviewing,
  error,
  cancel,
  analyze,
  config,
}: ReportProps) {
  const r = v.report!,
    s = v.setup,
    t = tr(s.en),
    labels = dimensions(s.en)
  const answered = v.turns.filter((x) => x.a?.trim()).length
  const total = answered ? Math.round(r.scores.reduce((a, b) => a + b) / 5) : '—'
  const title = [
    v.name,
    s.company,
    s.role,
    rounds(s.en)[s.round],
    new Date(v.at).toLocaleDateString(),
    clock(v.seconds),
  ]
    .filter(Boolean)
    .join(' · ')
  const count = v.turns.filter((turn, i) => turn.a?.trim() && r.reviews?.[i]).length
  const referenceCount = v.turns.filter((_, i) => r.references?.[i]).length
  const pendingReferences = v.turns.length - referenceCount
  const pendingReviews = answered - count
  const remaining = pendingReferences + pendingReviews + Number(answered > 0 && !r.modelName)
  const source =
    r.modelName ||
    (r.model ? t('模型评价', 'Model feedback') : t('本地规则评价', 'Rule-based feedback'))
  const heading = t('面试报告', 'Interview report')
  let status = error
  if (!status) {
    if (reviewing?.kind === 'overview') status = t('正在汇总本场表现…', 'Preparing overall assessment…')
    else if (reviewing?.kind === 'reference') status = t(`正在生成第 ${reviewing.index + 1} 题的参考答案…`, `Generating reference answer ${reviewing.index + 1}…`)
    else if (reviewing?.kind === 'answer') status = t(`正在点评第 ${reviewing.index + 1} 题的回答…`, `Reviewing answer ${reviewing.index + 1}…`)
    else if (!canReview) status = t('请配置可用的模型后再生成。', 'Configure a model to start.')
    else if (local) status = t(`使用本机 Ollama · ${reviewer}，预计 ${remaining} 次请求。`, `Local Ollama · ${reviewer} · ${remaining} remaining calls.`)
    else status = t(`使用 ${reviewer}，预计 ${remaining} 次请求，可能产生费用。`, `Using ${reviewer} for ${remaining} remaining calls. Fees may apply.`)
  }
  const exportReport = () =>
    download(
      'interview-report.txt',
      [
        heading,
        title,
        source,
        t('综合得分 ', 'Score ') + total,
        r.summary,
        r.good,
        r.improve,
        ...labels.map((x, i) => x + ' ' + (answered ? r.scores[i] : '—')),
        t('逐题分析', 'Answer reviews') + ' ' + count + '/' + answered,
        t('参考答案', 'Reference answers') + ' ' + referenceCount + '/' + v.turns.length,
        transcript(v),
      ].join('\n\n'),
    )
  const pos = (i: number, n: number) => [
    160 + Math.sin((2 * Math.PI * i) / 5) * n,
    130 - Math.cos((2 * Math.PI * i) / 5) * n,
  ]
  const shape = (values: number[]) => values.map((a, i) => pos(i, a).join(',')).join(' ')
  return (
    <main className="stack report">
      <div className="row">
        <h1>{heading}</h1>
        <div className="actions">
          <button onClick={exportReport}>
            <FileDown />
            {t('下载报告', 'Download')}
          </button>
          <button onClick={() => window.print()}>
            <Printer />
            PDF
          </button>
          <button className="primary" onClick={home}>
            <RefreshCcw />
            {t('再次练习', 'Practice again')}
          </button>
        </div>
      </div>
      {!!v.turns.length && (remaining > 0 || reviewing !== null) && (
        <div className="analysis-bar">
          <div role="status">
            <h3>
              <Sparkles />
              {t('回答点评', 'Answer reviews')} {count}/{answered} · {t('参考答案', 'Reference answers')} {referenceCount}/{v.turns.length}
            </h3>
            <small>{status}</small>
          </div>
          {reviewing !== null ? (
            <button onClick={cancel}>{t('停止分析', 'Stop')}</button>
          ) : (
            <div className="actions">
              <button onClick={config}>{t('配置模型', 'Settings')}</button>
              {canReview && (
                <button className="primary" onClick={analyze}>
                  {pendingReferences > 0 && !pendingReviews && (!answered || r.modelName)
                    ? t('生成参考答案', 'Generate reference answers')
                    : count || referenceCount || error
                      ? t('继续复盘', 'Resume review')
                      : t('生成逐题复盘', 'Review interview')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <div className="plan">
        <section className="card stack">
          <div className="row">
            <h2>{t('综合评价', 'Overall assessment')}</h2>
            <span className="badge ready">{source}</span>
          </div>
          <p>{title}</p>
          <div className="metrics">
            {[
              total,
              v.turns.filter((x) => x.a && x.parent == null).length + '/' + s.count,
              v.turns.filter((x) => x.a && x.parent != null).length,
            ].map((n, i) => (
              <div key={i}>
                <strong>{n}</strong>
                <small>
                  {
                    [
                      t('综合得分', 'Score'),
                      t('已答主问题', 'Main answers'),
                      t('已答追问', 'Follow-ups'),
                    ][i]
                  }
                </small>
              </div>
            ))}
          </div>
          <p>{r.summary}</p>
          <h3>{t('表现亮点', 'Strengths')}</h3>
          <p>{r.good}</p>
          <h3>{t('提升建议', 'Next steps')}</h3>
          <p>{r.improve}</p>
        </section>
        <section className="card stack">
          <h2>
            <ChartNoAxesCombined />
            {t('能力维度分析', 'Dimension scores')}
          </h2>
          <svg className="radar" viewBox="0 0 320 260" aria-hidden="true">
            {[100, 75, 50, 25].map((n) => (
              <polygon key={n} points={shape(Array(5).fill(n))} fill="#f7faff" stroke="#dbe4f6" />
            ))}
            {labels.map((x, i) => (
              <g key={i}>
                <line x1="160" y1="130" x2={pos(i, 100)[0]} y2={pos(i, 100)[1]} stroke="#dbe4f6" />
                <text
                  textAnchor="middle"
                  x={pos(i, 123)[0]}
                  y={pos(i, 123)[1] + 6}
                  fill="#4d5871"
                  fontSize="12"
                >
                  {x}
                </text>
              </g>
            ))}
            <polygon points={shape(r.scores)} stroke="#4169fc" fill="#4169fc33" strokeWidth="2" />
          </svg>
          {labels.map((x, i) => (
            <div className="row" key={i}>
              {x}
              <progress max="100" value={r.scores[i]} />
              <b>{answered ? r.scores[i] : '—'}</b>
            </div>
          ))}
        </section>
      </div>
      {clips.length > 0 && (
        <section className="card stack">
          <h2>{t('本场录像', 'Recordings')}</h2>
          <small>
            {t('录像仅在当前标签页保留，刷新前请下载。', 'Download before reloading this tab.')}
          </small>
          {clips.map((c, i) => (
            <div className="stack" key={i}>
              <video controls playsInline src={c.url} />
              <a href={c.url} download={c.filename}>
                {t('下载录像', 'Download video')} {i + 1}
              </a>
            </div>
          ))}
        </section>
      )}
      <section className="card stack">
        <h2>
          <MessagesSquare />
          {t('逐题复盘', 'Answer reviews')}
        </h2>
        {!v.turns.length && <p>{t('本场没有记录到回答。', 'No answers recorded.')}</p>}
        {referenceCount > 0 && (
          <small>
            {t(
              '参考答案根据题目独立生成。涉及个人经历时，请用自己的真实经历补全。',
              'Reference answers are generated from the question. Use your own experience to complete personal examples.',
            )}
          </small>
        )}
        {v.turns.map((turn, i) => {
          const review = r.reviews?.[i]
          const reference = r.references?.[i]
          return (
            <article key={i}>
              <h3>
                {turn.parent != null
                  ? t('追问', 'Follow-up') +
                    ' Q' +
                    v.turns.slice(0, turn.parent + 1).filter((x) => x.parent == null).length
                  : 'Q' + v.turns.slice(0, i + 1).filter((x) => x.parent == null).length}{' '}
                · {turn.q}
              </h3>
              {turn.parent != null && (
                <small>
                  {t('关联主问题', 'Main question')} · {v.turns[turn.parent]?.q}
                </small>
              )}
              {!turn.a?.trim() ? (
                <p>{t('本题已跳过。', 'Skipped.')}</p>
              ) : (
                <>
                  <div className="original">
                    <h4>{t('我的回答', 'My answer')}</h4>
                    <p>{turn.a}</p>
                  </div>
                  {review ? (
                    <div className="answer-review">
                      <div>
                        <h4>
                          <Sparkles />
                          {t('回答总结', 'Summary')}
                          <small>{review.model}</small>
                        </h4>
                        <p>{review.summary}</p>
                      </div>
                      <div className="feedback-pair">
                        <div>
                          <h4>
                            <CircleCheck />
                            {t('亮点', 'Strengths')}
                          </h4>
                          <p>{review.strengths}</p>
                        </div>
                        <div>
                          <h4>
                            <Lightbulb />
                            {t('待提升', 'Improvements')}
                          </h4>
                          <p>{review.improvements}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="tip">
                      {reviewing?.kind === 'answer' && reviewing.index === i
                        ? t('大模型正在分析这条回答…', 'Analyzing this answer…')
                        : source + ' · ' + r.notes[i]}
                    </div>
                  )}
                </>
              )}
              {reference && (
                <div className="reference">
                  <h4>
                    <Quote />
                    {t('参考答案', 'Reference answer')}
                    <small>{reference.model}</small>
                  </h4>
                  <p>{reference.text}</p>
                </div>
              )}
            </article>
          )
        })}
      </section>
    </main>
  )
}
