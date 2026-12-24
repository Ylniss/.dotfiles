#!/usr/bin/env nu

use _lib.nu *
use librewolf_init.nu *

# -------------- MAIN --------------

let repo_dir = (dotfiles-repo-dir)

let home_dir = if (is-windows) { $env.USERPROFILE } else { $env.HOME }
let config_dir = if (is-windows) { $env.LOCALAPPDATA } else { $'($env.HOME)/.config' }
let appdata_dir = if (is-windows) { $env.APPDATA } else { $'($env.HOME)/.config' }
let yazi_config_dir = if (is-windows) { $'($appdata_dir)/yazi/config' } else { $'($config_dir)/yazi' }
let niri_config_dir = $'($config_dir)/niri'
let applications_dir = $'($home_dir)/.local/share/applications'

let symlinks = [
  { src: 'nvim',                          desc: 'nvim',                       dest: $'($config_dir)/nvim' }
  { src: 'git/.gitconfig',                desc: '.gitconfig',                 dest: $'($home_dir)/.gitconfig' }
  { src: 'git/gitattributes-global',      desc: '.gitattributes-global',      dest: $'($home_dir)/.gitattributes-global' }
  { src: 'ideavim/.ideavimrc',            desc: '.ideavimrc',                 dest: $'($home_dir)/.ideavimrc',                  skip_on_android: true }
  { src: 'wezterm/wezterm.lua',           desc: 'wezterm wezterm.lua',        dest: $'($home_dir)/.config/wezterm/wezterm.lua',     skip_on_android: true }
  { src: 'wezterm/nvim-splits.lua',       desc: 'wezterm nvim-splits.lua',    dest: $'($home_dir)/.config/wezterm/nvim-splits.lua', skip_on_android: true }
  { src: 'wezterm/keys.lua',              desc: 'wezterm keys.lua',           dest: $'($home_dir)/.config/wezterm/keys.lua',        skip_on_android: true }
  { src: 'zsh/.zshrc',                    desc: '.zshrc',                     dest: $'($home_dir)/.zshrc' }
  { src: 'yazi/yazi.toml',                desc: 'yazi yazi.toml',             dest: $'($yazi_config_dir)/yazi.toml' }
  { src: 'yazi/keymap.toml',              desc: 'yazi keymap.toml',           dest: $'($yazi_config_dir)/keymap.toml' }
  { src: 'yazi/theme.toml',               desc: 'yazi theme.toml',            dest: $'($yazi_config_dir)/theme.toml',           linux_only: true }
  { src: 'yazi/package.toml',             desc: 'yazi package.toml',          dest: $'($yazi_config_dir)/package.toml' }
  { src: 'yazi/init.lua',                 desc: 'yazi init.lua',              dest: $'($yazi_config_dir)/init.lua' }
  { src: 'yazi/local-plugins/tab-hover.yazi',   desc: 'yazi tab-hover plugin',   dest: $'($yazi_config_dir)/plugins/tab-hover.yazi' }
  { src: 'yazi/local-plugins/nu-notify.yazi',   desc: 'yazi nu-notify plugin',   dest: $'($yazi_config_dir)/plugins/nu-notify.yazi' }
  { src: 'yazi/local-plugins/disk-info.yazi',   desc: 'yazi disk-info plugin',   dest: $'($yazi_config_dir)/plugins/disk-info.yazi' }
  { src: 'yazi/local-plugins/file-info.yazi',   desc: 'yazi file-info plugin',   dest: $'($yazi_config_dir)/plugins/file-info.yazi' }
  { src: 'yazi/local-plugins/system-info.yazi', desc: 'yazi system-info plugin', dest: $'($yazi_config_dir)/plugins/system-info.yazi' }
  { src: 'niri/config.kdl',               desc: 'niri config.kdl',            dest: $'($niri_config_dir)/config.kdl',           linux_only: true }
  { src: 'niri/scripts',                  desc: 'niri scripts',               dest: $'($niri_config_dir)/scripts',              linux_only: true }
  { src: 'waybar',                        desc: 'waybar',                     dest: $'($config_dir)/waybar',                    linux_only: true }
  { src: 'swaylock',                      desc: 'swaylock',                   dest: $'($config_dir)/swaylock',                  linux_only: true }
  { src: 'wpaperd',                       desc: 'wpaperd',                    dest: $'($config_dir)/wpaperd',                   linux_only: true }
  { src: 'foot/foot.ini',                 desc: 'foot foot.ini',              dest: $'($config_dir)/foot/foot.ini',             linux_only: true }
  { src: 'fuzzel/fuzzel.ini',             desc: 'fuzzel fuzzel.ini',          dest: $'($config_dir)/fuzzel/fuzzel.ini',         linux_only: true }
  { src: 'mako/config',                   desc: 'mako config',                dest: $'($config_dir)/mako/config',               linux_only: true }
  { src: 'librewolf/tridactylrc',         desc: 'tridactylrc',                dest: $'($home_dir)/.tridactylrc',                skip_on_android: true }
  { src: 'imv/config',                    desc: 'imv config',                 dest: $'($config_dir)/imv/config',                linux_only: true }
  { src: 'crawl/.crawlrc',                desc: 'crawl .crawlrc',             dest: $'($home_dir)/.crawlrc',                    linux_only: true }
  { src: 'onlyoffice/onlyoffice-desktopeditors.desktop', desc: 'onlyoffice desktop entry', dest: $'($applications_dir)/onlyoffice-desktopeditors.desktop', linux_only: true }
  { src: 'starship/starship.toml',        desc: 'starship.toml',              dest: $'($home_dir)/.config/starship.toml' }
  { src: 'tinted-theming/tinty/config.toml', desc: 'tinty config.toml',       dest: $'($config_dir)/tinted-theming/tinty/config.toml',  linux_only: true }
  { src: 'btop/btop.conf',                desc: 'btop btop.conf',             dest: $'($config_dir)/btop/btop.conf' }
  { src: 'calcure/config.ini',            desc: 'calcure config.ini',         dest: $'($config_dir)/calcure/config.ini',         linux_only: true }
  { src: 'fastfetch',                     desc: 'fastfetch',                  dest: $'($config_dir)/fastfetch' }
  { src: 'nushell/config.nu',             desc: 'nushell config.nu',          dest: $'($appdata_dir)/nushell/config.nu' }
  { src: 'nushell/env.nu',                desc: 'nushell env.nu',             dest: $'($appdata_dir)/nushell/env.nu' }
  { src: 'nushell/scripts',               desc: 'nushell scripts',            dest: $'($appdata_dir)/nushell/scripts' }
  { src: 'nushell/android-vendor-autoload/yazi.nu', desc: 'android yazi vendor-autoload override', dest: $'($home_dir)/.local/share/nushell/vendor/autoload/yazi.nu', android_only: true }
  { src: 'claude/AGENTS.md',              desc: 'claude CLAUDE.md',          dest: $'($home_dir)/.claude/CLAUDE.md' }
  { src: 'claude/dotfiles.settings.json', desc: 'claude shared settings',     dest: $'($home_dir)/.claude/dotfiles.settings.json' }
  { src: 'claude/statusline-command.sh',  desc: 'claude statusline-command.sh', dest: $'($home_dir)/.claude/statusline-command.sh' }
  { src: 'claude/skills',                 desc: 'claude skills',              dest: $'($home_dir)/.claude/skills' }
  { src: 'claude/agents',                 desc: 'claude agents',              dest: $'($home_dir)/.claude/agents' }
  { src: 'claude/rules',                  desc: 'claude rules',               dest: $'($home_dir)/.claude/rules' }
  { src: 'claude/hooks',                  desc: 'claude hooks',               dest: $'($home_dir)/.claude/hooks' }
  { src: 'claude/workflows',              desc: 'claude workflows',           dest: $'($home_dir)/.claude/workflows' }
  # claude2 reads these from its own config dir; settings, hooks and statusline reach it via --settings.
  { src: 'claude/AGENTS.md',              desc: 'claude2 CLAUDE.md',          dest: $'($home_dir)/.claude-2/CLAUDE.md' }
  { src: 'claude/skills',                 desc: 'claude2 skills',             dest: $'($home_dir)/.claude-2/skills' }
  { src: 'claude/agents',                 desc: 'claude2 agents',             dest: $'($home_dir)/.claude-2/agents' }
  { src: 'claude/rules',                  desc: 'claude2 rules',              dest: $'($home_dir)/.claude-2/rules' }
  { src: 'claude/workflows',              desc: 'claude2 workflows',          dest: $'($home_dir)/.claude-2/workflows' }
  { src: 'claude/skills',                 desc: 'codex skills',               dest: $'($home_dir)/.agents/skills' }
  { src: 'codex/dotfiles.config.toml',    desc: 'codex shared config',        dest: $'($home_dir)/.codex/config.toml' }
  { src: 'claude/AGENTS.md',              desc: 'codex AGENTS.md',            dest: $'($home_dir)/.codex/AGENTS.md' }
]

if (is-windows) { windows-require-symlink-capability }

prepare-codex-profile $repo_dir $home_dir
prepare-claude-settings $repo_dir $home_dir

for s in ($symlinks | where { |s|
  let skip_android = ($s.skip_on_android? | default false) and (is-android)
  let android_only = ($s.android_only? | default false) and (not (is-android))
  let linux_only = ($s.linux_only? | default false) and (not (is-linux))
  not ($skip_android or $android_only or $linux_only)
}) {
  create-symbolic-link $'($repo_dir)/($s.src)' $s.dest $s.desc
}

install-yazi-packages

install-bat-syntaxes

init-librewolf $repo_dir

ensure-gitconfig-local $home_dir

if (is-linux) { merge-handy-settings $repo_dir $home_dir }

if (is-windows) {
  set-crawl-rc-env $repo_dir
  allow-cfa-apps-if-needed
  set-cpu-priorities-if-needed
}

# -------------- FUNCTIONS --------------

# Codex writes machine state to the selected profile, so keep it local.
def prepare-codex-profile [repo_dir, home_dir] {
  let shared_path = $'($repo_dir)/codex/dotfiles.config.toml'
  let base = $'($home_dir)/.codex/config.toml'
  let profile = $'($home_dir)/.codex/dotfiles.config.toml'
  let has_profile = ($profile | path exists -n)
  let linked_profile = $has_profile and (($profile | path type) == 'symlink')
  let local_base = ($base | path exists -n) and (($base | path type) != 'symlink')

  if $has_profile and (not $linked_profile) and (not $local_base) {
    return
  }

  let base_config = if $local_base { open $base } else { {} }
  let profile_config = if $has_profile { open $profile } else { {} }
  let shared_config = (open $shared_path)
  let local_config = ($base_config | merge deep $profile_config | reject -o ...($shared_config | columns))

  mkdir ($profile | path dirname)
  if $linked_profile {
    if (is-windows) {
      windows-delete-reparse $profile
    } else {
      ^rm -f $profile
    }
  }
  $local_config | to toml | save -f $profile
  if $local_base { rm $base }
  print 'Codex local profile is ready'
}

# Claude writes /model and /effort to user settings, so keep that file local.
def prepare-claude-settings [repo_dir, home_dir] {
  let settings = $'($home_dir)/.claude/settings.json'
  let linked = ($settings | path exists -n) and (($settings | path type) == 'symlink')
  if not $linked {
    return
  }

  # A dangling link (old repo file already gone) has nothing worth keeping.
  let current = if ($settings | path exists) { open $settings } else { {} }
  let shared_keys = (open $'($repo_dir)/claude/dotfiles.settings.json' | columns)
  let local_settings = ($current | reject -o ...$shared_keys)

  if (is-windows) {
    windows-delete-reparse $settings
  } else {
    ^rm -f $settings
  }
  $local_settings | to json --indent 2 | save -f $settings
  print 'Claude local settings are ready'
}

# Handy rewrites its settings file and keeps API keys in it, so merge into it instead of linking.
def merge-handy-settings [repo_dir, home_dir] {
  let settings = $'($home_dir)/.local/share/com.pais.handy/settings_store.json'
  let current = if ($settings | path exists) { open $settings } else { {} }
  let merged = ($current | merge deep (open $'($repo_dir)/handy/settings.json'))
  if $merged == $current {
    print $'Handy settings (ansi blue)already up to date.(ansi reset)'
    return
  }

  # A running Handy would overwrite the file with its in-memory settings.
  if (ps | where name == 'handy' | is-not-empty) {
    warn 'Handy is running. Skipping its settings — quit it from the tray, then rerun this script.'
    return
  }

  mkdir ($settings | path dirname)
  $merged | to json --indent 2 | save -f $settings
  print $'(ansi green)Merged shared settings into Handy(ansi reset)'
}

def install-yazi-packages [] {
  if (which ya | is-empty) {
    warn 'ya CLI not found on PATH. Skipping yazi plugin install — install yazi, then rerun this script (or run `ya pkg install`).'
    return
  }
  print 'Installing yazi plugins via `ya pkg install`'
  try {
    ^ya pkg install
  } catch { |e|
    warn $'ya pkg install failed: ($e.msg)'
  }
}

# yazi's previewer uses bat, which ships without Nushell syntax.
def install-bat-syntaxes [] {
  if (which bat | is-empty) {
    warn 'bat not found on PATH. Skipping Nushell syntax install.'
    return
  }
  # `which` can find a stub that fails to run (e.g. App Execution Alias).
  let probe = try {
    ^bat --version | ignore
    { ok: true }
  } catch { |e|
    { ok: false, err: ($e.msg | str trim) }
  }
  if not $probe.ok {
    warn $'bat is on PATH but cannot run: ($probe.err). Skipping Nushell syntax install.'
    return
  }
  # Fails on a cache built by another bat version; the rebuild below fixes that.
  let langs = ^bat --list-languages | complete | get stdout | lines
  if ($langs | any { |l| $l =~ '^Nushell:' }) { return }
  let syntaxes_dir = $'(^bat --config-dir | str trim)/syntaxes'
  mkdir $syntaxes_dir
  let target = $'($syntaxes_dir)/nushell.sublime-syntax'
  print $'Downloading Nushell sublime-syntax to ($target)'
  try {
    http get 'https://raw.githubusercontent.com/stevenxxiu/sublime_text_nushell/master/nushell.sublime-syntax' | save -f $target
    print 'Rebuilding bat cache'
    ^bat cache --build
  } catch { |e|
    warn $'bat syntax install failed: ($e.msg)'
  }
}

def ensure-gitconfig-local [home_dir] {
  let gitconfig_local = $'($home_dir)/.gitconfig-local'
  if ($gitconfig_local | path exists) { return }
  print 'Creating .gitconfig-local with default user'
  "[user]\n\tname = Ylniss\n\temail = zupqa0@gmail.com\n" | save $gitconfig_local
}

# -------------- WINDOWS --------------

# Windows builds read options only from init.txt in the game dir; a user-level
# CRAWL_RC points them at this repo and survives game updates.
def set-crawl-rc-env [repo_dir] {
  let rc_path = ($'($repo_dir)/crawl/.crawlrc' | str replace --all '/' '\')
  let get_script = "[Environment]::GetEnvironmentVariable('CRAWL_RC', 'User')"
  if (^powershell -NoProfile -Command $get_script | str trim) == $rc_path {
    print $'CRAWL_RC (ansi blue)already points at the repo .crawlrc.(ansi reset)'
    return
  }

  let set_script = "[Environment]::SetEnvironmentVariable('CRAWL_RC', $env:CRAWL_RC_PATH, 'User')"
  with-env { CRAWL_RC_PATH: $rc_path } {
    ^powershell -NoProfile -Command $set_script
  }
  print $'(ansi green)Setting CRAWL_RC to(ansi reset) ($rc_path)'
}

def windows-dev-mode-enabled [] {
  let script = 'try { (Get-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" -Name AllowDevelopmentWithoutDevLicense -ErrorAction Stop).AllowDevelopmentWithoutDevLicense } catch { "0" }'
  (^powershell -NoProfile -Command $script | str trim) == "1"
}

def windows-cfa-enabled [] {
  try {
    (^powershell -NoProfile -Command "(Get-MpPreference).EnableControlledFolderAccess" | str trim) != "0"
  } catch { |e|
    warn $'Could not check Controlled Folder Access state: ($e.msg | str trim). Skipping CFA allow-list step.'
    false
  }
}

def windows-require-symlink-capability [] {
  if (is-elevated) or (windows-dev-mode-enabled) { return }
  error make { msg: "Cannot create symbolic links. Enable Developer Mode (Settings > System > For developers) or run this script as Administrator." }
}

def allow-cfa-app [exe_path, app_name] {
  ^powershell -NoProfile -Command $"Add-MpPreference -ControlledFolderAccessAllowedApplications '($exe_path)'"
  print $'Allowed ($app_name) through Controlled Folder Access'
}

# yazi and nushell need CFA access to delete files in protected folders.
def allow-cfa-apps-if-needed [] {
  if not (windows-cfa-enabled) { return }

  let apps = [
    { name: 'yazi', cmd: 'yazi' }
    { name: 'nushell', cmd: 'nu' }
  ]
  let resolved = $apps | each { |a|
    let r = (which $a.cmd)
    if ($r | is-empty) { null } else { { name: $a.name, path: ($r | get 0.path) } }
  } | compact

  if ($resolved | is-empty) { return }

  if (is-elevated) {
    for a in $resolved { allow-cfa-app $a.path $a.name }
    return
  }

  warn 'Controlled Folder Access is enabled. Run in an elevated PowerShell to allow these:'
  for a in $resolved { print $"  Add-MpPreference -ControlledFolderAccessAllowedApplications '($a.path)'" }
}

# Keeps the terminal responsive during builds. Windows matches the file name, so it applies no matter who starts
# the program, and everything cargo starts inherits its lowered priority.
def set-cpu-priorities-if-needed [] {
  let options_key = 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options'
  let missing = [
    { exe: 'cargo.exe', class: 5, label: 'below normal' }
    { exe: 'delta.exe', class: 6, label: 'above normal' }
  ] | insert key { |p| $'($options_key)\($p.exe)\PerfOptions' } | where { |p|
    let current = try { registry query --hklm $p.key CpuPriorityClass | get value } catch { null }
    $current != $p.class
  }

  if ($missing | is-empty) { return }

  if (is-elevated) {
    for p in $missing {
      ^reg add $'HKLM\($p.key)' /v CpuPriorityClass /t REG_DWORD /d $p.class /f
      print $'Set ($p.exe) CPU priority to ($p.label)'
    }
    return
  }

  warn 'CPU priorities for cargo and delta are not set. Run in an elevated PowerShell:'
  for p in $missing { print $'  reg add "HKLM\($p.key)" /v CpuPriorityClass /t REG_DWORD /d ($p.class) /f' }
}
