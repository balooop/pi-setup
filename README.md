# pi-setup

I use [Pi](https://github.com/earendil-works/pi) for coding in the terminal. I wanted to see the conversation without scrolling through every file read, script and diff. This is the profile I use, with optional matching themes for Rex.

- **Read the conversation.** File and shell calls start collapsed. Press Ctrl+O for the details or use `/skim` to jump between messages.
- **See what’s running.** The footer shows the model, effort and context usage. The roster shows active subagents. The editor has a gold input rail instead of a border.
- **Keep settings portable.** Install into a separate profile and preview updates before applying them. Credentials, providers, sessions and memory stay on your machine.

Tested on macOS. For Linux, use the same Node scripts and set `PI_CODING_AGENT_DIR` in your shell profile. Quick Look is macOS-only. Linux and Windows have not been verified.

## Install on a personal Mac

Use Node.js 22.19+ with npm. The current UI and sync tests pass with Node 24.24.0 and [Pi](https://github.com/earendil-works/pi) 1.11.0. If Pi isn't installed, use `npm install -g @earendil-works/pi-coding-agent@1.11.0`. Check `pi --version` before continuing.

Review the settings and extensions before running the installer.

```sh
git clone https://github.com/balooop/pi-setup.git
cd pi-setup
node install.mjs
cd ~
pi --agent-dir "$HOME/.pi/personal"
```

The installer creates `~/.pi/personal` **once**, using a temporary directory, `npm ci` and the committed lockfile. It skips dependency install scripts. It never merges with or replaces an existing profile, edits shell startup files or copies credentials. It needs access to the public npm registry unless the packages are cached. The checkout stays separate from the running configuration. `/reload` reads the installed profile, not this checkout. Sync edits first (see Update or undo).

On first launch, use `/login` to connect your own model provider, then `/model` to pick a model. No provider or account is hard-coded. After verifying the new profile, make it the default for new interactive shells on this Mac by adding this to `~/.zshrc`:

```sh
if [[ -f "$HOME/.pi/personal/.pi-setup.json" ]]; then
  export PI_CODING_AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/personal}"
fi
```

Start a new shell and run `pi` from the project. For old sessions and settings use `pi --agent-dir ~/.pi/agent`. The agent directory separates settings, not OS permissions: environment variables, home-level skills and project instructions may still be available. Only load trusted extensions and folders.

## Optional: Rex

1. Install [DM Mono](https://fonts.google.com/specimen/DM+Mono) in Font Book, including Medium and Medium Italic. Font files aren't bundled.
2. In Rex **Settings → Themes**, import `rex/paper-day` and `rex/paper-night` as Ghostty palettes. Assign them to light and dark mode respectively. Pi uses the matching pair automatically.
3. In **Settings → Interface → Appearance**, select Auto, Classic and Tint with Theme.
4. In **Settings → Terminal → Typography**, select DM Mono Regular and +10% line height. For bold and bold italic, choose Medium and Medium Italic under Advanced Font Settings. Set these manually: importing a palette doesn't necessarily set typography.

No custom Rex keybindings are needed. Cmd+K stays the session picker.

## Personal integrations

No MCP servers ship with this profile. Choose official provider endpoints for the services you use, such as Calendar or Drive, after checking their current availability and scopes. Use the profile flag for every setup command. For example, after replacing the placeholders:

```sh
pi mcp add SERVICE --agent-dir "$HOME/.pi/personal" --url 'https://YOUR-OFFICIAL-ENDPOINT/mcp'
pi mcp login SERVICE --agent-dir "$HOME/.pi/personal"
```

Check `/mcp` in the personal session. Keep credentials, OAuth state and server configuration **outside this repository**. Prefer read-only scopes. A service login is not permission to send, publish or modify anything.

## Daily use

To replace `USER` in the transcript, put your first name in `~/.pi/personal/display-name.txt` and run `/reload`. This file stays local. For a gold footer label, map provider/model keys to words or relative cost tiers in `~/.pi/personal/model-roles.json` (for example `{"provider/model":"$$$"}`). The one-to-five dollar signs are manual estimates at your usual effort, not measured spend or quality scores. Reload after edits. Project and model names use the primary text color. Context stays muted until 70% (warning) and 90% (error).

- If you enable codemode (`pi --tools +codemode`), completed scripts show a compact summary of nested calls when Pi provides them. Questionnaire and subagent controls keep their own renderers.
- Writes and edits start collapsed. **Ctrl+T** toggles Pi’s thinking display without leaving placeholder rows when hidden.
- **Ctrl+O** toggles tool results, clipboard image paths and large pasted text together. Pi and Rex clipboard filenames collapse to image counts in user messages. For image previews, use `/files` or Quick Look. Pi marks pastes over 10 lines or 1,000 characters; the last 100 marked drafts fold in memory until reload. Saved messages and model input are unchanged. **Esc Esc** opens the session tree. **Ctrl+Shift+F** searches the transcript.
- **/files** or **Ctrl+Shift+O** browses referenced files. **Ctrl+Shift+L** uses macOS Quick Look.
- `/skim` or **Ctrl+Shift+R** opens a read-only view of the current branch. ↑/↓ jump messages, ←/→ page, Space toggles fenced code, Esc returns. Outside Skim, Ctrl+Shift+K/J jump between marked messages and Ctrl+Left/Right move by word.
- For a decision, ask Pi to use `questionnaire`. Use arrows to choose or type your own answer. Tab between questions, then review and submit. Esc cancels.
- With an empty input, **↓** expands the roster and cycles pages. **↑** folds it. `/subagents-fleet` opens management; `/subagent-cost` shows reported costs. Spawning agents can incur charges. Two concurrent workers and eight spawns per run are defaults, not financial limits. No schedules are created during install.
- Web search sends queries to external providers (Exa, with Keenable as fallback). Retrieval-only mode avoids separate summarization calls, not provider charges. Don't send sensitive information.
- `MEMORY.md` starts empty in the personal profile. The guidance in `config/instructions.md` is installed as `AGENTS.md`. It asks Pi to save durable decisions during work; no separate memory service runs.

## Update or undo

Use one complete Git checkout per Mac. Commit only reviewed portable files here; the installed profile is a private copy. Do not sync whole agent directories, credentials, project trust, provider definitions, MCP settings, history, memory or local policies. AGENTS.md is seeded once; review future instructions.md changes manually. Use only integrations approved for each machine. The Rex palettes and font are applied separately.

For an existing checkout on `main`, from the repo root:

```sh
git fetch origin
git diff HEAD..origin/main    # review incoming changes
git merge --ff-only origin/main
node sync.mjs             # preview only
# Exit Pi sessions using this profile before applying.
node sync.mjs --apply     # prints the private backup path
node sync.mjs             # expect Already synced
```

For an existing ~/.pi/personal made by the original 426a153 installer, use `--from-original` on both preview and apply the first time. This requires that commit in local history. Do not use this flag for unrelated profiles. For a fresh Mac use install.mjs first. No command fetches Git updates or changes the shell for you.

Only the explicit file list in profile.mjs is deployed. Local file edits stop the update; settings and keybindings are merged by top-level key against the last installed template. Local-only keys stay local. Reconcile conflicts before retrying. To undo an update, close Pi, restore affected files and .pi-setup.json from the printed backup and move aside any newly added files. If npm manifests change, the whole npm directory is staged with npm ci (install scripts disabled) and the old one backed up. Keep package pins, manifest and lockfile in agreement. Restart Pi after applying.

Run sync after adding models to your local `models.json`. Every listed model with a window of at least 316,384 tokens gets a missing reserve set to auto-compact above 300,000, whether or not it is in the cycle. Smaller windows keep their existing settings. Existing overrides are preserved; review them manually when provider window sizes change. No model IDs are committed. Browser MCP is optional and machine-local: verify with `pi mcp list --agent-dir ~/.pi/personal`. Use an isolated browser, not your signed-in profile.

Run `node --test tests/*.test.mjs` (Node 24 or later). UI tests use the managed Pi installation or npm global install; set PI_NODE_MODULES to the directory containing @earendil-works for another layout. Remove the shell stanza and start a fresh shell to revert the default. To troubleshoot: `pi --agent-dir ~/.pi/personal --no-extensions --no-mcp --no-approve`.

### Upgrading Pi

The Pi CLI is installed separately. Before updating your daily profile, run `node --test tests/*.test.mjs` against the new Pi version, then try the profile in a separate terminal. Check the editor and footer at a narrow width, expand a tool with Ctrl+O, and open and close `/skim`. These integrations depend on Pi’s terminal APIs. Updating Pi alone does not change the extension packages pinned here.

## License and sources

My code is [MIT licensed](LICENSE). The third-party files below retain their original licenses.

- [`pi-compact-tools`](https://github.com/nedleeds/pi-compact-tools) 0.18.0, [`pi-subagents`](https://github.com/nicobailon/pi-subagents) 0.90.0 and [`pi-web-access`](https://github.com/nicobailon/pi-web-access) 0.49.0 are pinned. Only the needed package resources are enabled.
- `boxed.ts` and `roster.ts` use Pi's rendering APIs and the subagent status event bus. `questionnaire.ts` adapts [Pi's bundled example](https://github.com/earendil-works/pi/blob/v1.10.0/packages/coding-agent/examples/extensions/questionnaire.ts). See [MIT notices](licenses/MIT-notices.txt).
- `files.ts` changes the Quick Look shortcut in the [Armin Ronacher file picker](https://github.com/mitsuhiko/agent-stuff/blob/13bc8f87970bec8830aab0f1c0487d35aa7c0917/extensions/files.ts). See [Apache-2.0](licenses/files-Apache-2.0.txt).
