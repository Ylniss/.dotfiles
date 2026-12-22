import { readFileSync } from 'node:fs'

const { tool_input, tool_response } = JSON.parse(readFileSync(0, 'utf8'))
if (/(run|agent)\.mjs/.test(JSON.stringify(tool_input))) {
  const updates = tool_response.matchAll(/^\s*"(?:execPlan|progressTree)": ("(?:[^"\\]|\\.)*")/gm)
  const last = Array.from(updates).at(-1)
  if (last) console.log(JSON.stringify({ systemMessage: JSON.parse(last[1]) }))
}
