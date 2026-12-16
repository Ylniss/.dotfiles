const PROFILED_COMMANDS = [
  exec
  review
  resume
  queue
  archive
  delete
  unarchive
  fork
  mcp
  sandbox
]

def --wrapped codex [...args] {
  let command = ($args | get -o 0 | default '')
  let debug_command = ($args | get -o 1 | default '')
  let use_profile = (
    ($command == '')
    or ($command | str starts-with '-')
    or ($command in $PROFILED_COMMANDS)
    or ($command == 'debug' and $debug_command == 'prompt-input')
  )

  let mark_pane = ($nu.os-info.name == 'windows' and $env.TERM_PROGRAM? == 'WezTerm' and (is-terminal --stderr))
  if $mark_pane {
    print -en $"\u{1b}]1337;SetUserVar=IS_CODEX=dHJ1ZQ==\u{07}"
  }

  try {
    if $use_profile {
      ^codex --no-daemon --profile dotfiles ...$args
      return
    }

    ^codex ...$args
  } finally {
    if $mark_pane {
      print -en $"\u{1b}]1337;SetUserVar=IS_CODEX=\u{07}"
    }
  }
}
