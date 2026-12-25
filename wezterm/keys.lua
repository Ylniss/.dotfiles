-- ========================================================
-- keys
-- Wezterm key bindings + copy-mode key table
-- ========================================================

local wezterm = require("wezterm")
local act = wezterm.action
local nvim_splits = require("nvim-splits")

local M = {}

M.bindings = {
	{ key = "t", mods = "CTRL", action = act.SpawnTab("CurrentPaneDomain") },

	-- Small terminal pane docked at the bottom
	{
		key = "t",
		mods = "CTRL|SHIFT",
		action = act.Multiple({
			act.SplitVertical({ domain = "CurrentPaneDomain" }),
			act.ActivatePaneDirection("Down"),
			act.AdjustPaneSize({ "Down", 20 }),
		}),
	},

	{ key = "q", mods = "CTRL|SHIFT", action = act.CloseCurrentPane({ confirm = false }) },

	{ key = "w", mods = "CTRL|SHIFT", action = act.CloseCurrentTab({ confirm = false }) },

	-- split side by side
	{ key = "v", mods = "CTRL|SHIFT", action = act.SplitHorizontal({ domain = "CurrentPaneDomain" }) },

	-- split stacked
	{ key = "h", mods = "CTRL|SHIFT", action = act.SplitVertical({ domain = "CurrentPaneDomain" }) },

	{ key = "e", mods = "CTRL", action = act.ScrollByLine(-1) },
	{ key = "y", mods = "CTRL", action = act.ScrollByLine(1) },

	{ key = "F11", action = act.ToggleFullScreen },

	{ key = "l", mods = "SHIFT|ALT", action = act.ShowLauncher },

	-- On Windows a helper process can become WezTerm's foreground process mid-session.
	{
		key = "v",
		mods = "CTRL",
		action = wezterm.action_callback(function(window, pane)
			if pane:get_user_vars().IS_CODEX == "true" and pane:is_alt_screen_active() then
				-- SGR right-click invokes Codex's text paste without probing for an image.
				window:perform_action(act.SendString("\x1b[<2;1;1M\x1b[<2;1;1m"), pane)
				return
			end
			window:perform_action(act.PasteFrom("Clipboard"), pane)
		end),
	},

	-- Claude Code expects LF; Codex handles Alt+Enter as Insert Newline.
	{
		key = "Enter",
		mods = "SHIFT",
		action = wezterm.action_callback(function(window, pane)
			if pane:get_user_vars().IS_CODEX == "true" then
				window:perform_action(act.SendString("\x1b\r"), pane)
				return
			end
			window:perform_action(act.SendString("\n"), pane)
		end),
	},

	-- copy if text is selected, otherwise send interrupt
	{
		key = "c",
		mods = "CTRL",
		action = wezterm.action_callback(function(window, pane)
			local selected_text = window:get_selection_text_for_pane(pane)
			if selected_text ~= "" then
				window:perform_action(act.CopyTo("ClipboardAndPrimarySelection"), pane)
				window:perform_action(act.ClearSelection, pane)
			else
				window:perform_action(act.SendKey({ key = "c", mods = "CTRL" }), pane)
			end
		end),
	},
}

-- ConPTY turns Ctrl+Enter into a newline, so send Claude Code's other "send now" shortcut, Ctrl+X Ctrl+S.
-- Other programs get Ctrl+Enter in win32-input-mode form, because SendKey would send a plain Enter.
if wezterm.target_triple:find("windows") then
	table.insert(M.bindings, {
		key = "Enter",
		mods = "CTRL",
		action = wezterm.action_callback(function(window, pane)
			-- Claude Code can open nvim in its own pane as the external editor.
			local in_claude = pane:get_user_vars().IS_CLAUDE == "true" and not nvim_splits.is_nvim(pane)
			window:perform_action(act.SendString(in_claude and "\x18\x13" or "\x1b[13;28;10;1;8;1_"), pane)
		end),
	})
end

for _, key in ipairs({ "h", "j", "k", "l" }) do
	table.insert(M.bindings, nvim_splits.split_nav("move", key))
	table.insert(M.bindings, nvim_splits.split_nav("resize", key))
end

-- Ctrl + number to focus on <number> tab (0 = last)
for i = 1, 9 do
	table.insert(M.bindings, { key = tostring(i), mods = "CTRL", action = act.ActivateTab(i - 1) })
end
table.insert(M.bindings, { key = "0", mods = "CTRL", action = act.ActivateTab(-1) })

function M.copy_mode()
	if not wezterm.gui then
		return nil
	end
	local copy_mode = wezterm.gui.default_key_tables().copy_mode
	table.insert(copy_mode, { key = "l", mods = "SHIFT", action = act.CopyMode("MoveForwardWord") })
	table.insert(copy_mode, { key = "h", mods = "SHIFT", action = act.CopyMode("MoveBackwardWord") })
	return copy_mode
end

return M
