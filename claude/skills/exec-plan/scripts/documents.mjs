import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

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
