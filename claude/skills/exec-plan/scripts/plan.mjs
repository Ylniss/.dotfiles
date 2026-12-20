import { readFileSync, writeFileSync } from 'node:fs'

function locateSection(plan, title) {
  const lines = plan.split('\n')
  const visible = []
  let fence = ''
  let start = -1
  for (const [i, line] of lines.entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/s)
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = ''
      continue
    }
    if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      fence = marker[1]
      continue
    }
    if (line.startsWith('## ')) {
      if (start >= 0) return { lines, start, end: i, visible }
      if (line.trimEnd() === '## ' + title) start = i
      continue
    }
    if (start >= 0) visible.push(i)
  }
  return { lines, start, end: lines.length, visible }
}

export function section(plan, title) {
  const { lines, visible } = locateSection(plan, title)
  return visible.map(i => lines[i])
}

function editSection(plan, title, transform) {
  const target = locateSection(plan, title)
  if (target.start < 0) throw new Error('Brak sekcji ' + title + ' w planie')
  transform(target)
  return target.lines.join('\n')
}

function phaseDetails(plan) {
  const { lines, end, visible } = locateSection(plan, 'Phase detail')
  const blocks = []
  for (const i of visible) {
    const match = lines[i].match(/^### \[([ x!~])\] Phase ((\d+):.*)$/s)
    if (!match) continue
    const [, status, heading, id] = match
    if (blocks.length) blocks.at(-1).end = i
    blocks.push({ n: +id, status, heading, start: i + 1, end })
  }
  return { lines, blocks }
}

export function phases(source) {
  const plan = source.replaceAll('\r', '')
  const index = new Map()
  for (const line of section(plan, 'Phases')) {
    if (!line.trim()) continue
    const match = line.match(/^- \[([ x!~])\] (\d+)\. (.+)$/)
    if (!match || index.has(+match[2])) throw new Error('Błędny wpis w Phases: ' + line)
    index.set(+match[2], { status: match[1], name: match[3] })
  }
  if (!index.size) throw new Error('Brak faz w Phases')
  const seen = new Set()
  for (const { n, status } of phaseDetails(plan).blocks) {
    if (seen.has(n) || index.get(n)?.status !== status) throw new Error('Sprzeczne oznaczenia fazy ' + n)
    seen.add(n)
  }
  if (index.size !== seen.size) throw new Error('Brak nagłówka w Phase detail')
  return index
}

export function criteria(plan, n) {
  const { lines, blocks } = phaseDetails(readFileSync(plan, 'utf8'))
  const { heading, start, end } = blocks.find(block => block.n === n)
  return [heading, ...lines.slice(start, end)].join('\n').trim()
}

function update(plan, head, transform) {
  const source = readFileSync(plan, 'utf8')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const text = source.replaceAll('\r\n', '\n')
  const date = new Date().toLocaleDateString('sv-SE')
  const stamp = '_Last updated: ' + date + ' — commit `' + head.slice(0, 7) + '`_'
  const body = transform(text)
  if (body === text) return
  const result = body.replace(/^_Last updated:.*_$/m, stamp)
  phases(result)
  writeFileSync(plan, result.replaceAll('\n', eol))
}

function addSha({ lines, visible }, n, sha) {
  const i = visible.find(i => lines[i].startsWith('### [x] Phase ' + n + ':'))
  if (i === undefined) throw new Error('Brak ukończonej fazy ' + n)
  const suffix = ' — ' + sha.slice(0, 7)
  if (!lines[i].endsWith(suffix)) lines[i] += suffix
}

export function complete(plan, phase, head) {
  const { n, note, tip } = phase
  update(plan, head, text => {
    const status = phases(text).get(n).status
    if (status === 'x') return text
    if (status !== ' ') throw new Error('Zablokowana faza ' + n)
    const marked = editSection(text, 'Phases', ({ lines, visible }) => {
      const i = visible.find(i => lines[i].startsWith('- [ ] ' + n + '.'))
      lines[i] = lines[i].replace('[ ]', '[x]')
    })
    const result = editSection(marked, 'Phase detail', details => {
      const { lines, visible } = details
      const i = visible.find(i => lines[i].startsWith('### [ ] Phase ' + n + ':'))
      lines[i] = lines[i].replace('[ ]', '[x]')
      if (tip) addSha(details, n, tip)
    })
    const log = locateSection(readFileSync(note, 'utf8').replaceAll('\r', ''), 'Decisions log')
    if (log.start < 0) return result
    const decisions = log.lines.slice(log.start + 1, log.end).join('\n').trim()
    if (!decisions) return result
    return editSection(result, 'Decisions log (during implementation)', ({ lines, start, end }) => {
      const body = lines.slice(start, end).join('\n').trimEnd()
      lines.splice(start, end - start, body, '', decisions, '', ...(end === lines.length ? [''] : []))
    })
  })
}

export function fillRootShas(plan, waves, head) {
  const solo = waves.flat().filter(p => !p.dir)
  if (!solo.length) return
  update(plan, head, text => editSection(text, 'Phase detail', details => {
    for (const p of solo) addSha(details, p.n, p.tip)
  }))
}
