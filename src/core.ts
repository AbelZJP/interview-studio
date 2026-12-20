export interface Setup {
  company: string
  role: string
  round: number
  count: number
  follow: 'each' | 'end' | 'off'
  salary: boolean
  jd: string
  cv: string
  en: boolean
}
export const initial: Setup = {
  company: '',
  role: '',
  round: 0,
  count: 10,
  follow: 'each',
  salary: false,
  jd: '',
  cv: '',
  en: false,
}
export const tr = (en: boolean) => (cn: string, us: string) => (en ? us : cn)
export const rounds = (en: boolean) =>
  en ? ['First', 'Second', 'Final', 'HR'] : ['一面', '二面', '三面', 'HR 面']
export const randomQuestionCount = (random = Math.random) => 6 + Math.floor(random() * 5)
export function sample(en: boolean): Setup {
  const t = tr(en)
  return {
    ...initial,
    en,
    company: t('星河科技', 'Orbit Labs'),
    role: t('后端开发工程师', 'Backend Engineer'),
    jd: t(
      '负责电商平台订单服务的设计与开发，保障高并发下的数据一致性。\n熟悉 Python、FastAPI、Redis 和 MySQL，具备接口性能优化、服务监控及跨团队协作经验。',
      'Build reliable checkout services. Experience with Python, FastAPI, Redis, MySQL, performance tuning and monitoring.',
    ),
    cv: t(
      '三年 Python 后端开发经验，负责订单中心重构。使用 FastAPI 和 MySQL 开发订单服务，引入 Redis 缓存和请求幂等校验，将查询延迟从 300ms 降至 90ms。牵头推进压测和灰度发布。',
      'Three years in Python. Led checkout migration with FastAPI and MySQL. Used Redis to reduce query latency from 300ms to 90ms.',
    ),
  }
}
export interface Turn {
  q: string
  a?: string
  parent?: number
  draft?: string
}
export interface Plan {
  match: number | null
  insights: string[]
  questions: string[]
}
export interface AnswerReview {
  summary: string
  strengths: string
  improvements: string
  model: string
}
export interface ReferenceAnswer {
  text: string
  model: string
}
export interface Evaluation {
  // 与题目下标对应。跳过的题可以有参考答案，没有回答点评。
  reviews?: (AnswerReview | null)[]
  references?: (ReferenceAnswer | null)[]
  modelName?: string
  scores: number[]
  summary: string
  good: string
  improve: string
  notes: string[]
  model: boolean
}
export interface Session {
  id: string
  at: number
  setup: Setup
  plan: Plan
  turns: Turn[]
  index: number
  seconds: number
  name: string
  mode: string
  report?: Evaluation
  pending?: boolean
}
function evidence(a: string) {
  const length = [...a.trim()].length
  const signals = [
    /背景|当时|需求|目标|负责|问题|任务|项目|project|goal|task|problem/i,
    /我|主导|实现|推动|负责|\bi\b|led|built/i,
    /因为|所以|考虑|通过|采用|首先|选择|because|chose|by |using/i,
    /结果|最终|提升|降低|减少|达到|验证|result|improv|reduc|achiev/i,
    /\d|百分|一半|倍/,
  ]
  return signals.map((r) =>
    length ? Math.min(100, Math.round(Math.min(35, length * 0.6) + (r.test(a) ? 65 : 0))) : 0,
  )
}
export const dimensions = (en: boolean) =>
  en
    ? ['Context', 'Ownership', 'Reasoning', 'Outcome', 'Metrics']
    : ['背景交代', '个人贡献', '决策依据', '结果说明', '量化证据']
export function evaluate(s: Session): Evaluation {
  const en = s.setup.en,
    t = tr(en),
    answers = s.turns.filter((x) => x.a?.trim())
  const scores = dimensions(en).map((_, i) =>
    Math.round(answers.reduce((sum, x) => sum + evidence(x.a!)[i], 0) / (answers.length || 1)),
  )
  const strong = dimensions(en).filter((_, i) => scores[i] >= 65)
  const weak = dimensions(en).filter((_, i) => scores[i] < 65)
  return {
    model: false,
    scores,
    summary: t(
      `共记录 ${answers.length} 条有效回答。评分依据篇幅与表达线索，仅供结构练习，不判断专业正确性。`,
      `${answers.length} answers recorded. Scores reflect length and language cues, not technical accuracy.`,
    ),
    good: strong.length
      ? t('回答中有较明确的线索覆盖了', 'Your answers include ') + strong.join(' / ')
      : t('暂时没有足够的表达证据。', 'More detail is needed.'),
    improve: weak.length
      ? t('下一轮用具体案例补充', 'Use an example to develop ') + weak.join(' / ')
      : t('尝试精简回答，并补充方案取舍。', 'Try a shorter answer with trade-offs.'),
    notes: s.turns.map((x) => {
      if (!x.a) return t('本题未作答。', 'No answer recorded.')
      const scores = evidence(x.a)
      const advice = [
        t('补充项目背景、目标和约束，让听者理解问题的难度。', 'Explain the goal and constraints.'),
        t(
          '明确你独立承担的工作，并区分团队其他成员的贡献。',
          'Separate your contribution from that of the team.',
        ),
        t(
          '补充备选方案、选择依据和取舍，避免只描述做法。',
          'Describe the alternatives, rationale and trade-offs.',
        ),
        t(
          '补充上线后的结果与验证方法，形成完整的因果链。',
          'Describe the outcome and how you validated it.',
        ),
        t(
          '可补充前后对比、统计口径与时间范围，没有数据时说明实际反馈。',
          'Add a baseline and measurement window, or qualitative feedback.',
        ),
      ]
      const idx = [1, 2, 3, 0, 4].find((i) => scores[i] < 65)
      const hits = dimensions(en).filter((_, i) => scores[i] >= 65)
      if (idx === undefined)
        return t(
          '背景、个人行动、决策和结果都有涉及。可以进一步说明数据来源与适用边界。',
          'Good structure. Explain data sources and limitations.',
        )
      return (
        (hits.length ? t('已涉及', 'Covered: ') + hits.join('、') + t('。', '. ') : '') + advice[idx]
      )
    }),
  }
}
export function advance(s: Session, answer: string, follow: string): Session {
  const turns = s.turns.slice(),
    current = turns[s.index]
  turns[s.index] = { ...current, a: answer, draft: '' }
  if (current.parent == null && answer && follow && s.setup.follow !== 'off') {
    turns.splice(s.setup.follow === 'each' ? s.index + 1 : turns.length, 0, {
      q: follow,
      parent: s.index,
    })
  }
  return { ...s, turns, index: s.index + 1 }
}
