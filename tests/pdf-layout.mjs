import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pdfPageText } from '../src/pdf-layout.ts'

const run = (text, x, y, width = text.length * 6) => ({ text, x, y, width, size: 12 })

test('根据页面坐标恢复行、段落和同行片段的顺序', () => {
  assert.equal(pdfPageText([
    run('会议回放', 58, 70),
    run('经', 64, 25, 12),
    run('项目', 40, 25, 24),
    run('验', 76, 25, 12),
    run('•', 40, 70, 6),
    run('WebRTC ', 40, 41, 44),
    run('面试系统', 84, 41),
  ]), '项目经验\nWebRTC 面试系统\n\n• 会议回放')
})

test('双栏内容按栏依次读取，共用标题保留在前面', () => {
  assert.equal(pdfPageText([
    run('Python', 330, 100),
    run('前后端开发', 40, 120),
    run('工作经历', 40, 80),
    run('协作与部署', 40, 140),
    run('个人技术简历', 40, 38, 400),
    run('技术栈', 330, 80),
    run('面试工具', 40, 100),
    run('Redis', 330, 140),
    run('FastAPI', 330, 120),
  ]), '个人技术简历\n\n工作经历\n面试工具\n前后端开发\n协作与部署\n\n技术栈\nPython\nFastAPI\nRedis')
})

test('右对齐的日期与对应经历留在同一行', () => {
  assert.equal(pdfPageText([
    run('工作经历', 40, 40),
    run('Example A', 40, 70), run('2024 年 – 至今', 420, 70),
    run('Example B', 40, 88), run('2021.09 – 2024.01', 420, 88),
    run('Example C', 40, 106), run('Mar 2019 – Aug 2021', 420, 106),
  ]), '工作经历\n\nExample A 2024 年 – 至今\nExample B 2021.09 – 2024.01\nExample C Mar 2019 – Aug 2021')
})
