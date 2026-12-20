import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const models = JSON.parse(readFileSync(new URL('../models.json', import.meta.url)))
const levels = ['low', 'medium', 'high', 'xhigh', 'max']

export function agent(model, effort) {
  for (const [provider, { aliases }] of Object.entries(models)) {
    const id = Object.hasOwn(aliases, model) ? aliases[model] : model
    if (!Object.values(aliases).includes(id) && !(provider === 'codex' && /^gpt-[\w.-]+$/.test(id))) continue
    if (!levels.includes(effort))
      throw new Error('Nieznany effort: ' + effort)
    return { provider, model: id, effort }
  }
  throw new Error('Nieznany model: ' + model)
}

export function roles(host, phaseModel, phaseEffort, reviewModel, reviewEffort) {
  if (!Object.hasOwn(models, host)) throw new Error('Host: codex albo claude')
  const defaults = models[host]
  return {
    phase: agent(phaseModel, phaseEffort),
    review: agent(reviewModel, reviewEffort),
    check: agent(...defaults.check),
    split: agent(...defaults.split),
    apply: agent(defaults.apply, reviewEffort),
  }
}

export function command({ provider, model, effort }, mode) {
  if (!['read', 'edit'].includes(mode)) throw new Error('Tryb: read albo edit')
  if (provider === 'claude') {
    const tools = mode === 'read' ? ['--tools', 'Read,Glob,Grep'] :
      ['--tools', 'Read,Glob,Grep,Edit,Write', '--permission-mode', 'acceptEdits']
    return ['claude', '-p', '--model', model, '--effort', effort, '--output-format', 'json',
      '--no-session-persistence', ...tools]
  }
  return ['codex', 'exec', '--ephemeral', '--model', model, '-c', 'model_reasoning_effort="' + effort + '"',
    '--sandbox', mode === 'read' ? 'read-only' : 'workspace-write', '--color', 'never', '-']
}

// The npm .cmd shim cannot be spawned directly on Windows. Keep prompts out of cmd.exe.
function executable(name) {
  if (process.platform !== 'win32' || name !== 'codex') return [name]
  for (const dir of process.env.PATH.split(delimiter)) {
    if (!dir) continue
    const binary = join(dir, 'codex.exe')
    if (existsSync(binary)) return [binary]
    const cli = join(dir, 'node_modules/@openai/codex/bin/codex.js')
    if (existsSync(cli)) return [process.execPath, cli]
  }
  throw new Error('Brak codex.exe lub instalacji npm Codexa w PATH')
}

export function result(provider, stdout) {
  if (provider === 'codex') {
    if (!stdout.trim()) throw new Error('Brak odpowiedzi Codexa')
    return stdout.trim()
  }
  const reply = JSON.parse(stdout)
  if (reply.is_error || reply.subtype !== 'success' || !reply.result?.trim() || reply.permission_denials?.length)
    throw new Error('Claude nie ukończył zadania: ' + (reply.result || reply.subtype))
  return reply.result
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , model, effort, mode] = process.argv
  const worker = agent(model, effort)
  const [name, ...args] = command(worker, mode)
  const [program, ...prefix] = executable(name)
  const input = readFileSync(0, 'utf8')
  if (!input.trim()) throw new Error('Brak zadania na stdin')
  const child = spawnSync(program, [...prefix, ...args], {
    input, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(name + ' zakończył się błędem: ' + (child.stdout || child.signal || child.status))
  console.log(result(worker.provider, child.stdout))
}
