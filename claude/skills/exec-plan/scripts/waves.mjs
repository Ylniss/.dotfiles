function numbers(list) {
  if (!/^\d+(\s*,\s*\d+)*$/.test(list)) throw new Error('Błędna lista faz: ' + list)
  return list.split(',').map(Number)
}

function section(plan, title) {
  return plan.split(/^## /m).find(part => part.startsWith(title + '\n'))?.split('\n').slice(1) ?? []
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
  for (const line of section(plan, 'Phase detail')) {
    const match = line.match(/^### \[([ x!~])\] Phase (\d+):/)
    if (!match) continue
    const n = +match[2]
    if (seen.has(n) || index.get(n)?.status !== match[1]) throw new Error('Sprzeczne oznaczenia fazy ' + n)
    seen.add(n)
  }
  if (index.size !== seen.size) throw new Error('Brak nagłówka w Phase detail')
  return index
}

export function schedule(source, extra = []) {
  const index = phases(source)
  const before = new Map()
  const rows = new Set()
  for (const line of section(source.replaceAll('\r', ''), 'Order')) {
    if (!/^\s*(?:[-*+]\s*)?(?:\*\*)?wave\b/i.test(line) && !/^\s*[-*+]\s*\d+\s*←/.test(line)) continue
    const match = line.match(/^- Wave ([1-9]\d*):\s*(.+)$/)
    if (!match || rows.has(match[1])) throw new Error('Błędny wpis Order: ' + line)
    rows.add(match[1])
    for (const group of match[2].replace(/\([^()]*\)/g, '').split(';')) {
      const [left, right, ...rest] = group.split('←')
      const ids = numbers(left.trim())
      if (rest.length || (right !== undefined && ids.length !== 1)) throw new Error('Niejednoznaczne Order: ' + group)
      const deps = right === undefined ? [] : numbers(right.trim())
      for (const id of ids) {
        if (!index.has(id) || before.has(id)) throw new Error('Błędna faza w Order: ' + id)
        before.set(id, new Set(deps))
      }
    }
  }
  if (!before.size && index.size === 1) before.set(index.keys().next().value, new Set())
  if (before.size !== index.size) throw new Error('Uzupełnij Order dla wszystkich faz')
  for (const edge of extra) {
    if (!/^\d+:\d+$/.test(edge)) throw new Error('Oczekiwano faza:poprzednik')
    const [n, prev] = edge.split(':').map(Number)
    if (!before.has(n)) throw new Error('Nieznana faza ' + n)
    before.get(n).add(prev)
  }

  const pending = new Set()
  for (const [n, deps] of before) {
    const { status } = index.get(n)
    for (const prev of deps) {
      if (!index.has(prev)) throw new Error('Nieznany poprzednik ' + prev)
      if (status === ' ' && ['!', '~'].includes(index.get(prev).status))
        throw new Error('Zablokowany poprzednik ' + prev + ' fazy ' + n)
    }
    if (status === ' ') pending.add(n)
  }
  const waves = []
  while (pending.size) {
    const ready = [...pending].filter(n => [...before.get(n)].every(prev => !pending.has(prev)))
    if (!ready.length) throw new Error('Cykl w Order')
    waves.push(ready.sort((a, b) => a - b).map(n => ({ n, name: index.get(n).name })))
    for (const n of ready) pending.delete(n)
  }
  return waves
}
