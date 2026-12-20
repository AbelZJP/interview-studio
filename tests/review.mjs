import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, sample } from '../src/core.ts'
import { parseReview, questionRequest, reviewSession, reviewText } from '../src/review.ts'

function session() {
  const v = {
    setup: sample(false),
    turns: [
      { q: '介绍你的订单服务', a: '我将查询耗时从 300ms 优化到 90ms。' },
      { q: '另一道题', a: '' },
      { q: '为什么用索引？', parent: 0, a: '需要按用户和时间排序。' },
    ],
  }
  return { ...v, report: evaluate(v) }
}
const reply = {
  summary: '简述',
  strengths: '细节',
  improvements: '具体做法',
  reference: '我进行了优化。',
}
const overview = { summary: '总结', good: '优点', improve: '改进', scores: [85, 65, 73, 85, 92] }
const run = (v, ask, controller = new AbortController()) =>
  reviewSession(v, 'test-model', ask, controller.signal, (r) => {
    v.report = r
  })

test('按回答绑定结果，跳过空题，集中追问仅携带关联的主问题', async () => {
  const v = session()
  const calls = []
  await run(v, async (req) => {
    calls.push(req.data)
    return req.data.answers ? overview : { ...reply, summary: req.data.question }
  })
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[1].parent, { question: v.turns[0].q, answer: v.turns[0].a })
  assert.equal(calls[0].parent, undefined)
  assert.ok(!JSON.stringify(calls).includes(v.setup.cv))
  assert.deepEqual(
    v.report.reviews.map((x) => x?.summary),
    [v.turns[0].q, undefined, v.turns[2].q],
  )
  assert.equal(v.report.model, true)
  assert.equal(v.report.modelName, 'test-model')
})
test('结构不完整时只重试失败的回答，保留成功结果', async () => {
  const v = session()
  await assert.rejects(run(v, async ({ data }) => (data.parent ? { ...reply, reference: '' } : reply)))
  assert.equal(v.report.reviews[0].reference, reply.reference)
  assert.equal(v.report.reviews[2], null)
  const requests = []
  await run(v, async ({ data }) => {
    requests.push(data)
    return data.answers ? overview : reply
  })
  assert.equal(requests.length, 2)
  assert.equal(requests[0].question, v.turns[2].q)
})
test('保留已有指标，提示核对新数字，并拒绝非字符串输出', async () => {
  const v = session()
  await run(v, async ({ data }) =>
    data.answers ? overview : { ...reply, reference: '从 300ms 降到 90ms，提升 99%。' },
  )
  const r = v.report.reviews[0]
  assert.equal(r.reference, '从 300ms 降到 90ms，提升 【请核对数值】。')
  for (const label of ['回答总结', '亮点', '待提升', '参考回答'])
    assert.ok(reviewText(r, false).includes(label))
  assert.throws(() => parseReview({ ...reply, summary: [] }, 'test'))
})
test('中止后丢弃迟到的模型响应', async () => {
  const v = session(),
    controller = new AbortController()
  await assert.rejects(
    run(
      v,
      async () => {
        controller.abort()
        return reply
      },
      controller,
    ),
  )
  assert.equal(v.report.reviews, undefined)
})
test('没有作答时不调用大模型', async () => {
  const v = session()
  v.turns = []
  await run(v, () => assert.fail('不应请求模型'))
})
test('综合评价失败后无需再请求逐题分析', async () => {
  const v = session()
  await assert.rejects(
    run(v, async ({ data }) => (data.answers ? { ...overview, scores: [101] } : reply)),
  )
  assert.equal(v.report.model, false)
  await run(v, async ({ data }) => {
    assert.equal(data.answers.length, 2)
    return overview
  })
  assert.equal(v.report.model, true)
  assert.ok(questionRequest({ ...v, setup: sample(true) }, 0).instruction.includes('English'))
})
