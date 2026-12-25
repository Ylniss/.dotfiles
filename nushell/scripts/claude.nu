def --wrapped claude [...args] {
  let mark_pane = (is-wezterm-tty)
  if $mark_pane { set-wezterm-user-var IS_CLAUDE 'true' }

  try {
    ^claude --settings $'($nu.home-dir)/.claude/dotfiles.settings.json' ...$args
  } finally {
    if $mark_pane { set-wezterm-user-var IS_CLAUDE '' }
  }
}

# Second account: its own login lives in a separate config dir.
def --wrapped claude2 [...args] {
  with-env { CLAUDE_CONFIG_DIR: $'($nu.home-dir)/.claude-2' } { claude ...$args }
}
