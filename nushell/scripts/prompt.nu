# Starship blocks the prompt for seconds when the machine is busy, so a background job renders it and swaps it in.
# Until then the prompt shows the last render for this directory.

$env.LAST_PROMPT = { pwd: '', text: '' }

$env.config.hooks.pre_prompt ++= [{||
    # `job recv` on an empty mailbox fails and would turn the prompt's exit status into an error.
    let exit_code = $env.LAST_EXIT_CODE
    $env.LAST_PROMPT = (try { job recv --timeout 0sec } catch { $env.LAST_PROMPT })
    job flush
    $env.LAST_EXIT_CODE = $exit_code
}]

# A message instead of `job kill`, which is slow under load and fails when Starship has just exited.
$env.config.hooks.pre_execution ++= [{||
    job list | where description? == 'prompt' | each {|job| try { 'stale' | job send $job.id } } | ignore
}]

$env.PROMPT_COMMAND = {||
    let width = (term size).columns
    job spawn --description prompt {
        # Warnings would print over the line being edited.
        $env.STARSHIP_LOG = 'error'
        let text = (^starship prompt --cmd-duration $env.CMD_DURATION_MS $"--status=($env.LAST_EXIT_CODE)" --terminal-width $width)
        let is_stale = (try { job recv --timeout 0sec; true } catch { false })
        if $is_stale { return }

        commandline set-prompt $text
        { pwd: $env.PWD, text: $text } | job send 0
    } | ignore

    if $env.LAST_PROMPT.pwd == $env.PWD { return $env.LAST_PROMPT.text }

    # Same line count as the Starship prompt, so the swap doesn't shift the input line.
    $"\n(ansi red)in (ansi white_italic)($env.PWD | path basename)(ansi reset)\n(ansi green)➜(ansi reset) "
}

$env.PROMPT_COMMAND_RIGHT = ''
