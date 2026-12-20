import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, sample } from '../src/core.ts'
import { parseReview, questionRequest, referenceRequest, reviewSession, reviewText } from '../src/review.ts'

function session() {
  const v = {
    setup: sample(false),
    turns: [
      { q: '介绍你的订单服务', a: '我将查询耗时从 300ms 优化到 90ms。' },
      { q: '如何验证订单幂等？', a: '' },
      { q: '为什么用索引？', parent: 0, a: '需要按用户和时间排序。' },
    ],
  }
  return { ...v, report: evaluate(v) }
}

const reply = { summary: '简述', strengths: '细节', improvements: '具体做法' }
const reference = { reference: '使用覆盖索引前，先通过 EXPLAIN 检查扫描行数。' }
const overview = { summary: '总结', good: '优点', improve: '改进', scores: [85, 65, 73, 85, 92] }
const isReference = (req) => 'reference' in req.schema.properties
const respond = (req) => (isReference(req) ? reference : req.data.answers ? overview : reply)
const run = (v, ask, controller = new AbortController()) =>
  reviewSession(v, 'test-model', ask, controller.signal, (r) => {
    v.report = r
  })

test('每题独立生成参考答案，点评和综合评价只使用已回答的问题', async () => {
  const v = session()
  const calls = []
  await run(v, async (req) => {
    calls.push(req)
    return respond(req)
  })

  assert.equal(calls.length, 6)
  const references = calls.filter(isReference).map(({ data }) => data)
  assert.deepEqual(references.map(({ question }) => question), v.turns.map(({ q }) => q))
  assert.deepEqual(references[2], {
    role: v.setup.role, round: '一面', question: v.turns[2].q, parentQuestion: v.turns[0].q,
  })
  const sent = JSON.stringify(references)
  assert.ok(!sent.includes(v.turns[0].a) && !sent.includes(v.turns[2].a))
  assert.ok(!sent.includes(v.setup.jd) && !sent.includes(v.setup.cv))
  assert.deepEqual(calls[4].data.parent, { question: v.turns[0].q, answer: v.turns[0].a })
  assert.deepEqual(calls.at(-1).data.answers.map(({ question }) => question), [v.turns[0].q, v.turns[2].q])
  assert.equal(v.report.reviews[1], null)
  assert.deepEqual(v.report.references[1], { text: reference.reference, model: 'test-model' })
  assert.equal(v.report.modelName, 'test-model')
})

test('单条参考答案失败仍能完成点评和综合评价，继续时仅补缺失的参考答案', async () => {
  const v = session()
  await assert.rejects(run(v, async (req) =>
    isReference(req) && req.data.question === v.turns[1].q ? { reference: '' } : respond(req),
  ))
  assert.equal(v.report.references[1], null)
  assert.equal(v.report.reviews[0].summary, reply.summary)
  assert.equal(v.report.model, true)
  const requests = []
  await run(v, async (req) => {
    requests.push(req)
    return respond(req)
  })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].data.question, v.turns[1].q)
})

test('旧报告保留原点评并补独立参考答案，旧版改写结果不会作为参考答案使用', async () => {
  const v = session()
  const review = { ...reply, reference: '旧版改写', model: 'old-model' }
  Object.assign(v.report, { model: true, modelName: 'old-model', reviews: [review, null, review] })
  await run(v, async (req) => {
    assert.ok(isReference(req))
    return reference
  })
  assert.equal(v.report.reviews[0].model, 'old-model')
  assert.equal(v.report.references[0].text, reference.reference)
  assert.equal(v.report.modelName, 'old-model')
  assert.ok(!reviewText(v.report.reviews[0], false).includes('旧版改写'))
  assert.throws(() => parseReview({ ...reply, summary: [] }, 'test'))
})

test('中止后丢弃迟到的模型响应', async () => {
  const v = session(), controller = new AbortController()
  await assert.rejects(
    run(
      v,
      async () => {
        controller.abort()
        return reference
      },
      controller,
    ),
  )
  assert.equal(v.report.references, undefined)
  assert.equal(v.report.reviews, undefined)
})

test('全跳过的场次只生成参考答案，没有记录的场次不发请求', async () => {
  const v = session()
  v.turns = [{ q: '怎么限流？', a: '' }, { q: '如何设计索引？', a: ' ' }]
  await run(v, async (req) => {
    assert.ok(isReference(req))
    return reference
  })
  assert.equal(v.report.references.length, 2)
  assert.equal(v.report.reviews, undefined)
  assert.equal(v.report.model, false)

  const empty = { ...v, turns: [], report: evaluate({ ...v, turns: [] }) }
  await run(empty, () => assert.fail('不应请求模型'))
})

test('综合评价失败后仅补综合评价，技术常量和示例数字原样保留', async () => {
  const v = session()
  await assert.rejects(
    run(v, async (req) => (req.data.answers ? { ...overview, scores: [101] } : respond(req))),
  )
  assert.equal(v.report.model, false)
  await run(v, async ({ data }) => {
    assert.equal(data.answers.length, 2)
    return overview
  })
  assert.equal(v.report.model, true)
  assert.ok(questionRequest({ ...v, setup: sample(true) }, 0).instruction.includes('English'))
  assert.ok(referenceRequest({ ...v, setup: sample(true) }, 0).instruction.includes('English'))

  const technical = session()
  const text = 'HTTP 429 表示请求过多；先检查 Retry-After。'
  await run(technical, async (req) => isReference(req) ? { reference: text } : respond(req))
  assert.equal(technical.report.references[0].text, text)
})
