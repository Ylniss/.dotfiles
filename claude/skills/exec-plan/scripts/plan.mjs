import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { phases } from './waves.mjs'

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

function addSha(text, n, sha) {
  const pattern = new RegExp('^### \\[x\\] Phase ' + n + ':.*$', 'm')
  const suffix = ' — ' + sha.slice(0, 7)
  if (!pattern.test(text)) throw new Error('Brak ukończonej fazy ' + n)
  return text.replace(pattern, line => line.endsWith(suffix) ? line : line + suffix)
}

export function complete(plan, phase, head) {
  const { n, note, tip } = phase
  update(plan, head, text => {
    const status = phases(text).get(n).status
    if (status === 'x') return text
    if (status !== ' ') throw new Error('Zablokowana faza ' + n)
    let result = text.replace(new RegExp('^- \\[ \\] ' + n + '\\.', 'm'), '- [x] ' + n + '.')
      .replace('### [ ] Phase ' + n + ':', '### [x] Phase ' + n + ':')
    if (tip) result = addSha(result, n, tip)
    const decisions = readFileSync(note, 'utf8').replaceAll('\r', '')
      .split(/^## Decisions log\s*$/m)[1]?.split(/^## /m)[0].trim()
    if (!decisions) return result
    const sections = result.split(/(?=^## )/m)
    const index = sections.findIndex(section => section.startsWith('## Decisions log (during implementation)'))
    if (index < 0) throw new Error('Brak sekcji Decisions log w planie')
    sections[index] = sections[index].trimEnd() + '\n\n' + decisions + '\n\n'
    return sections.join('')
  })
}

export function fillRootShas(plan, waves, head) {
  const solo = waves.flat().filter(p => !p.dir)
  if (solo.length) update(plan, head, text => solo.reduce((body, p) => addSha(body, p.n, p.tip), text))
}

export function criteria(plan, n) {
  const details = readFileSync(plan, 'utf8').split(/^### \[[ x!~]\] Phase /m)
  return details.find(s => s.startsWith(n + ':')).split(/^## /m)[0].trim()
}

export function documentsOnly(files) {
  return files.length > 0 && files.every(file => /\.(md|txt|rst|adoc)$/i.test(file) &&
    !/(^|\/)(CMakeLists|requirements[^/]*|constraints[^/]*)\.txt$/i.test(file))
}

export function textChecks(cwd, files) {
  const checks = []
  for (const file of files) {
    if (!documentsOnly([file])) continue
    const path = join(cwd, file)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size > 1024 * 1024) continue
    const bytes = readFileSync(path)
    const text = bytes.toString('utf8')
    checks.push({ file, utf8: Buffer.from(text).equals(bytes), bom: text.startsWith('\uFEFF'),
      finalLF: text.endsWith('\n'), lines: text.split('\n').length - Number(text.endsWith('\n') || !text) })
  }
  return checks
}
