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
  reference: string
  model: string
}
export interface Evaluation {
  // 逐题结果和原始问答使用同一下标，跳过或尚未分析的题目保留空位。
  reviews?: (AnswerReview | null)[]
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
const terms =
  '服务 订单 缓存 高并发 接口 性能 优化 用户 产品 数据 设计 增长 需求 运营 分析 机器学习 深度学习 向量 检索 测试 营销 市场 销售 客户 预算 管理 转化 电商 项目管理 协作 推荐 系统 工程 架构 交互 监控 项目落地 招聘 财务 成本 供应链 教育 内容 运维 前端 后端 全栈 安全 语言模型 自动化'.split(
    ' ',
  )
function extract(s: string) {
  const english = s.match(/[a-zA-Z][\w+#.-]*/g)?.map((w) => w.replace(/[.-]+$/, '')) || []
  return [
    ...new Set([
      ...english.filter(
        (w) =>
          w.length > 1 &&
          !/^(and|the|with|for|of|in|on|or|an|to|as|is|are|we|you|our|have|experience|skills|years|be|your|at|will|work)$/i.test(
            w,
          ),
      ),
      ...terms.filter((w) => s.includes(w)),
    ]),
  ]
}
const fragment = (s: string) =>
  s
    .split(/[\n。；，,;]+/)
    .map((x) => x.trim())
    .find((x) => x.length >= 4)
    ?.slice(0, 48)
export function localPlan(s: Setup, variant = 0): Plan {
  const { en, jd, cv, round } = s,
    t = tr(en)
  const keywords = extract(jd),
    hit = keywords.filter((w) => cv.toLowerCase().includes(w.toLowerCase()))
  const missing = keywords.filter((x) => !hit.includes(x))
  const match = keywords.length && cv.trim() ? Math.round((hit.length / keywords.length) * 100) : null
  const job = s.role.trim() || t('这个岗位', 'this role'),
    company = s.company.trim() || t('我们公司', 'our company')
  const skill = hit[variant % hit.length] || keywords[0] || fragment(jd) || job
  const task = fragment(jd) || job,
    project = fragment(cv) || t('最近的项目', 'your last project')
  const tech = [
    t(
      `请用一个真实案例解释你如何运用「${skill}」。最关键的决策是什么？`,
      `Where have you applied ${skill}, and what decision mattered most?`,
    ),
    t(
      `简历中提到「${project}」。你具体负责哪一部分，怎么衡量结果？`,
      `Regarding “${project}”, what did you own and how did you measure outcomes?`,
    ),
    t(
      `如果要完成「${task}」，你会如何拆分工作并验证第一版？`,
      `How would you deliver and validate a first iteration for “${task}”?`,
    ),
    t(
      '请介绍一次最难定位的问题。你排除了哪些可能，依据是什么？',
      'Describe a difficult problem. What possibilities did you rule out and why?',
    ),
    t(
      `如果团队缺乏${missing[0] || skill}经验，你会怎样降低交付难度？`,
      `How would you deliver if the team lacked experience with ${missing[0] || skill}?`,
    ),
    t(
      '如果可用时间减半，你会舍弃哪些需求？哪些底线不能让步？',
      'If time were cut in half, what would you cut or protect?',
    ),
    t(
      '讲一次你和协作方意见相左的经历。如何推动双方达成一致？',
      'How did you resolve a disagreement with a partner?',
    ),
    t(
      '如果重做刚才的项目，你最希望改变哪项决策？为什么？',
      'What decision would you change if you repeated this project?',
    ),
  ]
  const hr = [
    t(
      `是什么让你想加入${company}？如何判断这个机会适合你？`,
      `Why ${company}, and how do you assess fit?`,
    ),
    t('你为什么考虑新的工作机会？', 'Why are you exploring new opportunities?'),
    t('哪一次负面反馈真正改变了你的工作习惯？', 'How has critical feedback changed your work habits?'),
    tech[6],
    t('团队分工不明确时，你如何主动推进？', 'How do you handle unclear ownership?'),
    tech[5],
    t('你最希望从直属主管那里得到什么支持？', 'What support do you need from your manager?'),
    t('你未来两年的职业规划是什么？', 'What are your career goals for the next two years?'),
  ]
  const pool = round === 3 ? hr : tech
  const start = ([0, 1, 5, 0][round] + variant) % pool.length
  const questions = [
    t(
      `你好，欢迎参加${company}的面试。请做一个简短的自我介绍，重点谈谈你与${job}相关的经历。`,
      `Welcome to ${company}. Please introduce yourself and highlight your experience relevant to ${job}.`,
    ),
    ...pool.slice(start),
    ...pool.slice(0, start),
    t(
      '你对这个岗位和团队有什么想进一步了解的？',
      'What questions do you have about this role or team?',
    ),
  ].slice(0, s.count)
  if (s.salary)
    questions[s.count - 1] = t(
      '你的期望薪资区间是多少？如果预算低于预期，你会如何协商？',
      'What salary range are you aiming for, and how would you negotiate a lower offer?',
    )
  return {
    questions,
    match,
    insights: [
      match === null
        ? t(
            '材料不足以计算关键词匹配度，建议面试时主动说明岗位相关经历。',
            'Not enough keywords to estimate overlap. Describe relevant experience.',
          )
        : t(
            `按 JD 关键词覆盖计算，共命中 ${hit.length}/${keywords.length} 项。${hit.slice(0, 6).join('、')}`,
            `JD keyword overlap: ${hit.length}/${keywords.length}. ${hit.slice(0, 6).join(', ')}`,
          ),
      t(
        `准备一个关于「${missing[0] || skill}」的案例，说明个人决策和验证结果。`,
        `Prepare a case about ${missing[0] || skill} with your decisions and measurable results.`,
      ),
      [
        t('重点复习核心技能的应用场景。', 'Review your core skills.'),
        t('准备好解释项目中的方案取舍。', 'Explain project trade-offs.'),
        t('准备跨团队协作和资源分配案例。', 'Prepare a leadership example.'),
        t('梳理求职动机与职业规划。', 'Clarify your motivation and goals.'),
      ][round],
    ],
  }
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
export function probe(a: string, en: boolean) {
  const t = tr(en),
    scores = evidence(a)
  const idx = [1, 2, 3, 4, 0].find((i) => scores[i] < 65)
  if (idx === undefined && a.length > 85) return ''
  const hint = fragment(a) || a.slice(0, 20)
  return (
    t(`你提到「${hint}」。`, `You mentioned “${hint}”. `) +
    [
      t('能补充一下当时的目标和限制条件吗？', 'What constraints shaped the goal?'),
      t('其中哪一部分是你独立完成的？', 'Which part did you own?'),
      t(
        '你当时还考虑过什么方案，为什么选择这个做法？',
        'What alternatives did you consider and why this one?',
      ),
      t('最后如何验证你的做法有效？', 'How did you validate the outcome?'),
      t('能用前后对比的数据说明效果吗？', 'Can you quantify the before and after?'),
      t('如果再做一次，你会优先改进什么？', 'What would you improve next time?'),
    ][idx ?? 5]
  )
}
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
