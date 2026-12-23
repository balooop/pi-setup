# Pi in Rex

My personal Pi setup for macOS. Boxed input, compact tool calls, interactive questions and a small live subagent roster. The original Pi welcome stays. Rex is optional.

## Install on a personal Mac

Use Node.js 22.19+ with npm. Tested with Node 26.5.0 and [Pi](https://github.com/earendil-works/pi) 1.10.0. If Pi isn't installed, use `npm install -g @earendil-works/pi-coding-agent@1.10.0`. Check `pi --version` before continuing.

From the root of this checkout:

```sh
node install.mjs
cd ~
pi --agent-dir "$HOME/.pi/personal"
```

The installer creates `~/.pi/personal` **once**, using a temporary directory, `npm ci` and the committed lockfile. It skips dependency install scripts. It never merges with or replaces an existing profile, edits shell startup files or copies credentials. It needs access to the public npm registry unless the packages are cached. The checkout stays separate from the running configuration.

On first launch, use `/login` to connect your own model provider, then `/model` to pick a model. No provider or account is hard-coded. For convenience, optionally add this to your personal `~/.zshrc`:

```sh
alias pipersonal='pi --agent-dir "$HOME/.pi/personal"'
```

Run `pipersonal` from the project you want to use. Plain `pi` still uses its usual profile. The agent directory separates settings, not OS permissions: environment variables, home-level skills and project instructions may still be available. Only load trusted extensions and folders.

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

- **Ctrl+O** expands tool results, including full commands and paths. **Esc Esc** opens the session tree. **Ctrl+Shift+F** searches the transcript.
- **/files** or **Ctrl+Shift+O** browses referenced files. **Ctrl+Shift+R** uses macOS Quick Look.
- For a decision, ask Pi to use `questionnaire`. Use arrows to choose or type your own answer. Tab between questions, then review and submit. Esc cancels.
- With an empty input, **↓** expands the roster and cycles pages. **↑** folds it. `/subagents-fleet` opens management; `/subagent-cost` shows reported costs. Spawning agents can incur charges. Two concurrent workers and eight spawns per run are defaults, not financial limits. No schedules are created during install.
- Web search sends queries to external providers (Exa, with Keenable as fallback). Retrieval-only mode avoids separate summarization calls, not provider charges. Don't send sensitive information.
- `MEMORY.md` starts empty in the personal profile. The guidance in `config/instructions.md` is installed as `AGENTS.md`. It asks Pi to save durable decisions during work; no separate memory service runs.

## Update or undo

The profile is a copy, not a symlink. Pulling changes does not activate them. Exit Pi when idle, back up your profile privately, compare the changed templates and copy only the changes you want. Keep local logins, settings, sessions and memory out of Git. If dependency versions change, update `config/settings.json`, `config/npm/package.json` and its lockfile together and test a fresh install first.

To stop using the setup, launch plain `pi` and remove the optional alias. To start fresh, move `~/.pi/personal` to a private backup first. To troubleshoot one session, use `pi --agent-dir "$HOME/.pi/personal" --no-extensions --no-mcp --no-approve`.

## Sources

- [`pi-compact-tools`](https://github.com/nedleeds/pi-compact-tools) 0.18.0, [`pi-subagents`](https://github.com/nicobailon/pi-subagents) 0.90.0 and [`pi-web-access`](https://github.com/nicobailon/pi-web-access) 0.49.0 are pinned. Only the needed package resources are enabled.
- `boxed.ts` and `roster.ts` use Pi's rendering APIs and the subagent status event bus. `questionnaire.ts` adapts [Pi's bundled example](https://github.com/earendil-works/pi/blob/v1.10.0/packages/coding-agent/examples/extensions/questionnaire.ts). See [MIT notices](licenses/MIT-notices.txt).
- `files.ts` is the unmodified [Armin Ronacher file picker](https://github.com/mitsuhiko/agent-stuff/blob/13bc8f87970bec8830aab0f1c0487d35aa7c0917/extensions/files.ts). See [Apache-2.0](licenses/files-Apache-2.0.txt).
