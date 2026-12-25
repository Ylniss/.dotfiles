def is-wezterm-tty [] { (is-terminal --stderr) and $env.TERM_PROGRAM? == 'WezTerm' }

def set-wezterm-user-var [name: string, value: string] {
  print -en $"\u{1b}]1337;SetUserVar=($name)=($value | encode base64)\u{07}"
}

def layout-dev [] {
  let pane_id = $env.WEZTERM_PANE
  let right_pane = (wezterm cli split-pane --right --percent 40 --pane-id $pane_id)
  wezterm cli split-pane --bottom --percent 20 --pane-id $right_pane
  wezterm cli activate-pane --pane-id $pane_id
}

def layout-bg [] {
  let pane_id = $env.WEZTERM_PANE
  wezterm cli split-pane --right --percent 60 --pane-id $pane_id
  wezterm cli split-pane --bottom --percent 50 --pane-id $pane_id
  wezterm cli activate-pane --pane-id $pane_id
}

