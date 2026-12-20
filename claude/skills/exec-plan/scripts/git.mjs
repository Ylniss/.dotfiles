import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trimEnd()
}

export const inDir = dir => (...args) => git('-C', dir, ...args)
export const mergeHead = (here = git) => existsSync(here('rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD'))
  ? here('rev-parse', 'MERGE_HEAD') : ''
export const paths = output => output.split('\0').filter(Boolean)

export function assertHead(here, branch, head) {
  if (here('branch', '--show-current') !== branch || here('rev-parse', 'HEAD') !== head)
    throw new Error('Nieoczekiwany branch lub HEAD, oczekiwano ' + branch + ' ' + head)
}

export function assertClean(here) {
  if (here('status', '--porcelain') || mergeHead(here))
    throw new Error('Nieczyste drzewo lub otwarty merge')
}

export function createWorktree(p, head) {
  if (!existsSync(p.dir)) {
    const branch = git('branch', '--list', p.branch)
    if (branch && git('rev-parse', p.branch) !== head) throw new Error('Obcy branch ' + p.branch)
    const args = branch ? [p.branch] : ['-b', p.branch, head]
    git('worktree', 'add', p.dir, ...args)
  }
  const here = inDir(p.dir)
  assertHead(here, p.branch, head)
  assertClean(here)
}

export function cleanup(p) {
  git('merge-base', '--is-ancestor', p.tip, 'HEAD')
  if (existsSync(p.dir)) {
    const here = inDir(p.dir)
    assertHead(here, p.branch, p.tip)
    assertClean(here)
    git('worktree', 'remove', p.dir)
  }
  if (git('branch', '--list', p.branch)) {
    if (git('rev-parse', p.branch) !== p.tip) throw new Error('Branch fazy zmienił się po scaleniu')
    git('branch', '-d', p.branch)
  }
  if (git('worktree', 'list', '--porcelain').split('\n').includes('branch refs/heads/' + p.branch) ||
      existsSync(p.dir) || git('branch', '--list', p.branch)) throw new Error('Niepełne sprzątanie fazy ' + p.n)
}

export function beginMerge(tip) {
  if (!mergeHead()) {
    assertClean(git)
    try {
      git('merge', '--no-ff', '--no-commit', tip)
    } catch (error) {
      if (!git('ls-files', '-u')) throw error
    }
  }
  if (mergeHead() !== tip) throw new Error('Obcy lub brakujący MERGE_HEAD')
  return paths(git('diff', '--name-only', '--diff-filter=U', '-z'))
}

export function stage(here, ...files) {
  if (files.length) here('add', '--', ...files)
  else here('add', '-A')
  // A CRLF blob may be stored verbatim when Git does not normalize line endings.
  const whitespace = here('config', '--default', 'cr-at-eol', '--get', 'core.whitespace')
  here('-c', 'core.whitespace=' + whitespace, 'diff', '--cached', '--check')
  return here('write-tree')
}

export function matchesSnapshot(here, tree) {
  return here('write-tree') === tree && !here('diff', '--name-only') && !here('ls-files', '--others', '--exclude-standard')
}

export function assertSnapshot(here, tree) {
  if (!matchesSnapshot(here, tree)) throw new Error('Zmiany po weryfikacji, powtórz check')
}

// The process can exit after Git moves HEAD but before we persist the checkpoint.
export function commit(here, { parent, second, tree, message }) {
  if (here('rev-parse', 'HEAD') === parent) {
    assertSnapshot(here, tree)
    if (mergeHead(here) !== (second || '')) throw new Error('Nieoczekiwany MERGE_HEAD')
    here('commit', '-m', message)
  }
  const sha = here('rev-parse', 'HEAD')
  const parents = second ? parent + ' ' + second : parent
  if (here('show', '-s', '--format=%P %T', sha) !== parents + ' ' + tree)
    throw new Error('Nieoczekiwani rodzice lub zawartość commita')
  assertClean(here)
  return sha
}
