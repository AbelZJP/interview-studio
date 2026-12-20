import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localPlan, sample, initial, probe, advance, evaluate } from '../src/core.ts'

test('材料不足时不生成虚构匹配度', () => {
  assert.equal(localPlan(initial).match, null)
  assert.equal(localPlan({ ...initial, jd: 'Python' }).match, null)
  assert.equal(localPlan({ ...initial, jd: 'Redis Python', cv: 'Redis' }).match, 50)
})
test('题量、面试轮次与谈薪选项生效', () => {
  for (const en of [false, true])
    for (const count of [5, 10]) {
      const s = { ...sample(en), count }
      const p = localPlan(s)
      assert.equal(p.questions.length, count)
      assert.equal(new Set(p.questions).size, count)
      assert.notDeepEqual(localPlan({ ...s, round: 3 }).questions, p.questions)
      assert.match(localPlan({ ...s, salary: true }).questions.at(-1), /薪资|salary/)
    }
})
const base = { setup: sample(false), index: 0, turns: [{ q: '第1题' }, { q: '第2题' }] }
test('立即追问插入当前题之后，追问不会再递归追问', () => {
  const next = advance(base, '回答', '深入一下')
  assert.equal(next.turns[1].parent, 0)
  assert.equal(advance(next, '已回答', '追问').turns.length, 3)
  assert.equal(base.turns.length, 2)
})
test('统一追问保留主问题顺序和父级关系', () => {
  const s = { ...base, setup: { ...base.setup, follow: 'end' } }
  const next = advance(advance(s, '回答', '深入1'), '回答', '深入2')
  assert.deepEqual(
    next.turns.map((x) => x.parent),
    [undefined, undefined, 0, 1],
  )
})
test('关闭追问或跳过时不追加问题', () => {
  assert.equal(
    advance({ ...base, setup: { ...base.setup, follow: 'off' } }, '答', '追').turns.length,
    2,
  )
  assert.equal(advance(base, '', '追').turns.length, 2)
})
test('空白回答无分数，实际回答产生逐条反馈', () => {
  const r = evaluate(base)
  assert.ok(r.scores.every((x) => x === 0))
  const answer = '我通过分析订单慢查询，最终降低了 40% 的延迟'
  assert.match(probe(answer, false), /订单/)
  const assessed = evaluate(advance(base, answer, ''))
  assert.ok(assessed.scores.every((x) => x > 0 && x <= 100))
  assert.equal(assessed.notes.length, 2)
})
