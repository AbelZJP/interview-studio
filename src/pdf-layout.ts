export type PdfTextRun = { text: string; x: number; y: number; width: number; size: number }
type Row = { y: number; size: number; runs: PdfTextRun[] }

function rowsFrom(items: PdfTextRun[]) {
  const runs = items
    .filter((item) => item.text.trim())
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: Row[] = []
  for (const run of runs) {
    const last = rows.at(-1)
    if (last && run.y - last.y <= Math.max(2, Math.min(last.size, run.size) * 0.28)) {
      last.runs.push(run)
    } else {
      rows.push({ y: run.y, size: run.size, runs: [run] })
    }
  }
  rows.forEach((row) => row.runs.sort((a, b) => a.x - b.x))
  return rows
}

function lineText(row: Row) {
  let text = ''
  let previous: PdfTextRun | undefined
  for (const run of row.runs) {
    if (previous && (
      /\s$/.test(previous.text) || /^\s/.test(run.text) ||
      run.x - previous.x - previous.width > Math.max(1, Math.min(run.size, previous.size) * 0.22)
    )) text += ' '
    text += run.text.trim()
    previous = run
  }
  return text
}

function renderRows(rows: Row[]) {
  const lineGaps = rows.slice(1).map((row, i) => ({
    gap: row.y - rows[i].y,
    size: Math.max(row.size, rows[i].size),
  })).filter(({ gap, size }) => gap <= 2 * size)
    .map(({ gap }) => gap).sort((a, b) => a - b)
  const leading = lineGaps.length >= 2 ? lineGaps[Math.floor((lineGaps.length - 1) / 2)] : 0
  return rows.map((row, i) => {
    const previous = rows[i - 1]
    const paragraph = previous && row.y - previous.y > Math.max(leading * 1.35, 1.65 * Math.max(row.size, previous.size))
    return (i === 0 ? '' : paragraph ? '\n\n' : '\n') + lineText(row)
  }).join('')
}

function splitRow(row: Row, cut: number) {
  const left = row.runs.filter((run) => run.x < cut)
  return {
    left,
    right: row.runs.slice(left.length),
    spanning: left.some((run) => run.x + run.width > cut - 4),
  }
}

function gutter(rows: Row[]) {
  const cuts = new Set<number>()
  for (const { runs } of rows) {
    runs.forEach((run, index) => {
      const previous = runs[index - 1]
      if (!previous || run.x - previous.x - previous.width >= 24)
        cuts.add(Math.round(run.x / 8) * 8 - 12)
    })
  }
  let best: { cut: number; start: number; score: number } | undefined
  for (const cut of cuts) {
    const left: number[] = [], right: number[] = [], spanning: number[] = []
    for (const row of rows) {
      const parts = splitRow(row, cut)
      if (parts.spanning) {
        spanning.push(row.y)
        continue
      }
      if (parts.left.length) left.push(row.y)
      const text = parts.right.map((run) => run.text).join(' ').trim()
      // 右侧的短日期通常属于同一行的经历条目。
      if (text.length >= 4 && /[a-z\p{Script=Han}]/iu.test(text) &&
          !/^(?:(?:19|20)\d{2}\s*[-.年/]|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4})/i.test(text))
        right.push(row.y)
    }
    if (left.length < 3 || right.length < 3) continue
    const start = Math.max(left[0], right[0])
    const end = Math.min(left.at(-1)!, right.at(-1)!)
    if (end - start < 24) continue
    const within = (y: number) => y >= start - 10 && y <= end + 10
    const paired = Math.min(left.filter(within).length, right.filter(within).length)
    const score = paired - 2 * spanning.filter(within).length
    if (score >= 3 && (!best || score > best.score)) best = { cut, start, score }
  }
  return best
}

export function pdfPageText(items: PdfTextRun[]) {
  const rows = rowsFrom(items)
  const columns = gutter(rows)
  if (!columns) return renderRows(rows)

  const blocks: string[] = []
  const left: Row[] = [], right: Row[] = []
  function flush() {
    for (const column of [left, right]) {
      if (column.length) blocks.push(renderRows(column))
      column.length = 0
    }
  }

  for (const row of rows) {
    const parts = splitRow(row, columns.cut)
    if (parts.spanning || row.y < columns.start - 2 * row.size) {
      flush()
      blocks.push(lineText(row))
    } else {
      if (parts.left.length) left.push({ ...row, runs: parts.left })
      if (parts.right.length) right.push({ ...row, runs: parts.right })
    }
  }
  flush()
  return blocks.join('\n\n')
}
