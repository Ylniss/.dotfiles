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

def set-wezterm-user-var [name: string, value: string] {
  print -en $"\u{1b}]1337;SetUserVar=($name)=($value | encode base64)\u{07}"
}

def --wrapped codex [...args] {
  let command = ($args | get -o 0 | default '')
  let debug_command = ($args | get -o 1 | default '')
  let use_profile = (
    ($command == '')
    or ($command | str starts-with '-')
    or ($command in $PROFILED_COMMANDS)
    or ($command == 'debug' and $debug_command == 'prompt-input')
  )

  let windows_tty = ((is-windows) and (is-terminal --stderr))
  let mark_pane = ((is-terminal --stderr) and $env.TERM_PROGRAM? == 'WezTerm')
  if $mark_pane {
    $env.EXEC_PLAN_SESSION = (random uuid)
    set-wezterm-user-var EXEC_PLAN_SESSION $env.EXEC_PLAN_SESSION
    set-wezterm-user-var IS_CODEX 'true'
  }

  try {
    if $use_profile {
      ^codex --no-daemon --profile dotfiles ...$args
      return
    }

    ^codex ...$args
  } finally {
    if $mark_pane {
      set-wezterm-user-var EXEC_PLAN_SESSION ''
      set-wezterm-user-var IS_CODEX ''
    }
    # A crashed Codex leaves win32-input-mode on, which garbles nushell input.
    if $windows_tty {
      print -en "\u{1b}[?9001l"
    }
  }
}
