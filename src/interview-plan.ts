import type { Plan, Setup } from './core'

type FailureReason = 'format' | 'truncated' | 'count' | 'duplicate' | 'evidence'

export class InterviewPlanError extends Error {
  readonly reason: FailureReason

  constructor(reason: FailureReason) {
    super(reason)
    this.reason = reason
  }
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]/gu, '')
}

function evidenceText(text: string) {
  return normalize(text).replace(/["'“”‘’「」『』,、:;!?。]/g, '')
}

function containsEvidence(source: string, value: unknown): value is string {
  if (typeof value !== 'string') return false
  const evidence = evidenceText(value)
  return evidence.length >= 2 && evidence.length <= 64 && source.includes(evidence)
}

function absentEvidence(value: unknown) {
  return value == null || (typeof value === 'string' && !value.trim())
}

export function validateInterviewPlan(value: unknown, setup: Setup): Plan {
  if (!value || typeof value !== 'object') throw new InterviewPlanError('format')
  const { questions, insights, match } = value as Partial<Record<keyof Plan, unknown>>
  if (!Array.isArray(questions)) throw new InterviewPlanError('format')
  if (questions.length < 6 || questions.length > 10) throw new InterviewPlanError('count')

  const jd = evidenceText(setup.jd), resume = evidenceText(setup.cv)
  const roleQuestionCount = questions.length - Number(setup.salary)
  let resumeQuestions = 0
  const texts = questions.map((item, index) => {
    if (!item || typeof item !== 'object') throw new InterviewPlanError('format')
    const { question, jdEvidence, resumeEvidence } = item
    if (typeof question !== 'string' || !question.trim() || question.length > 3000) throw new InterviewPlanError('format')
    if (index === roleQuestionCount) {
      if (!absentEvidence(jdEvidence) || !absentEvidence(resumeEvidence)) throw new InterviewPlanError('evidence')
      return question.trim()
    }
    if (!containsEvidence(jd, jdEvidence)) throw new InterviewPlanError('evidence')
    if (containsEvidence(resume, resumeEvidence)) resumeQuestions++
    else if (!absentEvidence(resumeEvidence)) throw new InterviewPlanError('evidence')
    return question.trim()
  })
  const distinct = new Set(texts.map((question) => evidenceText(question).replace(/\.+$/g, '')))
  if (distinct.size !== texts.length) throw new InterviewPlanError('duplicate')
  if (resumeQuestions < Math.ceil(roleQuestionCount / 2)) throw new InterviewPlanError('evidence')
  return {
    match: typeof match === 'number' && match >= 0 && match <= 100 ? match : null,
    insights: Array.isArray(insights)
      ? insights.filter((insight): insight is string => typeof insight === 'string' && !!insight.trim() && insight.length <= 3000)
      : [],
    questions: texts,
  }
}
