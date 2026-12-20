import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sample } from '../src/core.ts'
import { InterviewPlanError, validateInterviewPlan } from '../src/interview-plan.ts'

const setup = { ...sample(false), count: 6, jd: '订单服务、高并发下的数据一致性、性能优化、服务监控、跨团队协作、回滚演练' }
const grounded = [
  { question: '订单中心重构时，你怎么把旧接口迁到新订单链路？', jdEvidence: '订单服务', resumeEvidence: '订单中心重构' },
  { question: '请求幂等校验遇到并发请求时，你如何保证订单只写入一次？', jdEvidence: '高并发下的数据一致性', resumeEvidence: '请求幂等校验' },
  { question: '你如何测得查询延迟从 300ms 降至 90ms？', jdEvidence: '性能优化', resumeEvidence: '300ms 降至 90ms' },
  { question: '灰度发布期间，你用什么信号判断订单服务是否需要暂停扩量？', jdEvidence: '服务监控', resumeEvidence: '灰度发布' },
  { question: '如果压测发现瓶颈在下游团队的接口，你会如何推进跨团队协作？', jdEvidence: '跨团队协作', resumeEvidence: null },
  { question: '如果新旧订单表存在双写，回滚演练会如何核对数据？', jdEvidence: '回滚演练', resumeEvidence: null },
]
const result = { match: 82, insights: ['准备压测口径和异常时的处理路径。'], questions: grounded }

test('接收来自 JD 和简历的出题依据，继续向会话保存题目文本', () => {
  assert.deepEqual(validateInterviewPlan(result, setup), { ...result, questions: grounded.map(({ question }) => question) })
})

test('允许自然改写，不因引用标点或实际题数与目标略有出入而拒绝整套题', () => {
  const paraphrased = {
    ...grounded[2], question: '你说订单查得更快了，当时怎样保证前后两次测试的条件相同？',
    jdEvidence: '「性能优化」', resumeEvidence: '300ｍｓ 降至 “90ms”',
  }
  const plan = validateInterviewPlan({ questions: [...grounded.slice(0, 2), paraphrased, ...grounded.slice(3)] }, { ...setup, count: 8 })
  assert.equal(plan.questions.length, 6)
  assert.equal(plan.questions[2], paraphrased.question)
  assert.equal(plan.match, null)
  assert.deepEqual(plan.insights, [])
})

test('区分材料依据、重复题目和题数问题', () => {
  for (const item of [
    { question: '请做一下自我介绍。' },
    { ...grounded[0], jdEvidence: 'GPU 集群调度' },
    { ...grounded[0], question: '你如何切换 Kafka 消费组？', resumeEvidence: 'Kafka' },
  ]) {
    assert.throws(() => validateInterviewPlan({ ...result, questions: [item, ...grounded.slice(1)] }, setup), { reason: 'evidence' })
  }
  const duplicate = { ...grounded[1], question: grounded[1].question.replace('？', ' ? ') }
  assert.throws(() => validateInterviewPlan({ ...result, questions: [duplicate, ...grounded.slice(1)] }, setup), { reason: 'duplicate' })
  assert.throws(() => validateInterviewPlan({ ...result, questions: grounded.slice(1) }, setup), { reason: 'count' })
})

test('至少半数岗位问题需要使用简历依据，谈薪题只在启用时放在最后', () => {
  const scenarios = grounded.map((item) => ({ question: '你会如何处理' + item.jdEvidence + '？', jdEvidence: item.jdEvidence, resumeEvidence: null }))
  assert.throws(() => validateInterviewPlan({ ...result, questions: scenarios }, setup), InterviewPlanError)
  const salary = { question: '你期望的薪资区间是多少？', jdEvidence: null, resumeEvidence: null }
  const withSalary = { ...result, questions: [...grounded.slice(0, -1), salary] }
  assert.equal(validateInterviewPlan(withSalary, { ...setup, salary: true }).questions.at(-1), salary.question)
  assert.throws(() => validateInterviewPlan(withSalary, setup), InterviewPlanError)
})
