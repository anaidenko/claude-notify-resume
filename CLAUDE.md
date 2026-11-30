# CLAUDE.md

Notes for working on this repo with Claude Code. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) for tests and the release process; this file
only records what is easy to get wrong.

## The one rule

**A hook must never break the user's session.** These scripts run on every
turn, so every failure path exits 0 silently — missing binary, malformed
payload, unreadable transcript. Do not add a path that can exit non-zero, and
do not "improve" error handling by surfacing errors to the user.

## Traps that already cost hours

- **`bash -x` traces a command *and still runs it*.** Asserting on a trace is
  how the macOS suite used to deliver real banners on every test run. Use the
  `CLAUDE_NOTIFY_BIN` stub directory instead — `test/run-macos-tests.sh` shows
  the pattern.
- **Never change `BUNDLE_ID`** in `scripts/setup-macos-icon.sh`. macOS grants
  notification permission per bundle id, once, on that id's first appearance.
  A new id turns every existing install into an unapproved sender whose
  banners vanish with no error and a success exit code.
- **A `-title` starting with `[` is swallowed by `terminal-notifier`,** which
  falls back to its own default of "Terminal". Hence the `TEST ·` marker rather
  than `[TEST]`.
- **`notify.sh` deliberately puts `/opt/homebrew/bin` ahead of the caller's
  `PATH`** — hooks inherit a minimal environment where `node` and
  `terminal-notifier` are both missing. Prepending a stub directory to `PATH`
  therefore does not shadow them; that is what `CLAUDE_NOTIFY_BIN` is for.
- **`ai-title` is an internal transcript record, not a public API.** It is how
  the banner learns the chat's name. Keep the fallback to the project directory
  name working.
- **A manual chat rename is a `custom-title` record, not a new `ai-title`.**
  Worse, after a rename the transcript keeps re-emitting the *old* `ai-title`
  on every turn, *after* each `custom-title` — so "last title record wins"
  silently reverts the rename. The parser must prefer `custom-title` by type;
  position in the file proves nothing.
- **Never spoof the sender with a fake, script-only bundle.** The `-sender`
  scheme swallowed the body click by design, and macOS's willingness to launch
  the fake app on click proved undocumented and flaky: it worked, then refused
  (unsigned), then launched at *delivery* time after signing, then went silent
  even with a fresh `usernoted`. The answer was a real compiled app
  (`claude-notify.swift`) that posts natively — the icon and the body click
  stopped being enemies the moment the notification had a real owner.
- **`usernoted` caches the notification→app binding.** Rebuilding a bundle
  leaves banners bound to the old snapshot; `killall usernoted` resets the
  daemon (it restarts itself). A useful diagnostic, though not a fix for the
  spoofed-sender scheme above.
- **A cold `activate` of Terminal opens its startup window,** so a `do script`
  on top yields two windows — one empty, one yours. Check
  `application "Terminal" is running` (which does not launch it) and reuse the
  startup window on a cold start. Same for iTerm.
- **Stub probes need `</dev/null`.** An `osascript -e …` call without a heredoc
  inherits the caller's stdin; the test stub reads stdin to capture heredoc
  bodies, so without the redirect the suite hangs forever.
- **Never build the click action by nesting quotes.** It once nested a shell
  command inside an AppleScript literal inside a single-quoted `-execute` arg;
  a space produced `\ ` and an apostrophe closed a layer early, both silently.
  The click now calls `open-session.sh` with `printf %q` arguments — keep any
  new logic in that script rather than growing the string again.
- **`TERM_PROGRAM` is empty in the hook environment,** so the host app cannot be
  detected at click time (by then the frontmost app is Notification Centre).
  `notify.sh` walks the process tree while the hook runs and passes
  `CLAUDE_NOTIFY_HOST` through to the click. The walk must happen *before*
  delivery detaches. Once `notify.sh` exits, the detached child is reparented
  to launchd and its walk ends at once. 1.3.0 lost the host that way: the walk
  still lived in `notify-macos.sh`, and every fallback click opened Terminal.
  The suite catches this by running `notify.sh` detached under a symlinked
  `/bin/bash` posing as iTerm, because `ps` reports a symlink by its own path.
  A copied system binary will not work as the stand-in: macOS kills it on
  launch.
- **VS Code sends a `vscode://` URL to its *last active* window,** not to the
  window that owns the session. The extension's `open?session=<id>` handler
  then opens the session in that window's project, which means a new, empty
  session in the wrong folder. Focusing the right window first (`open -b
  com.microsoft.VSCode <folder>`) and then sending the URL raced, and lost one
  run in three. `&windowId=<N>` routes deterministically. N is the window's
  log directory number, read at notify time from the extension host's open
  files (`logs/<session>/window<N>/exthost/`). The host's pid travels with it,
  so the click can check that the window still exists. Read the routing from
  each window's `Claude VSCode.log` (`webview_focused`, `engine_ui_attach`):
  with no screen or accessibility access, those logs were the only signal.
- **A bare `osascript` notification is owned by Script Editor** — clicking it
  opens Script Editor's file dialog. Send user-facing notifications through
  `terminal-notifier` when it is available (`notify()` in `open-session.sh`).
- **Claude Code overwrites a Terminal tab's `custom title`** with the chat's
  own name, so a marker written there does not survive and tab reuse silently
  degrades to a new window per click. Match the tab by tty instead — find it
  with `ps ax -o tty=,command=` against `claude --resume <id>`.
- **The click handler gets a minimal PATH too,** not just the hook. Missing
  this made `open-session.sh` report "VS Code CLI not found" on a machine where
  `code` was installed — it simply was not on the click's PATH.
- **The state paths still say `claude-code-notify`** — `~/.claude/claude-code-notify`
  and `~/.local/state/claude-code-notify` — and that is deliberate. The plugin was
  renamed to `claude-notify-resume`, but renaming those directories would orphan
  the click state and icon bundle of every existing install for no user-visible
  gain. Same reasoning as `BUNDLE_ID`: internal identifiers stay put.
- **shellcheck versions disagree, so CI pins one.** Ubuntu's apt ships 0.9.0,
  which flags `A && B || C` (SC2015) where 0.11.0 stays quiet — a lint that was
  clean locally failed on the first CI run. The workflow fetches 0.11.0 directly
  and then runs `npm run lint`, so CI and a developer run the same check.
- **Marketplaces are keyed by the `name` inside `marketplace.json`,** not by
  repo URL. This repo and `claude-video-digest` both declared `"name":
  "anaidenko"`, so adding the second one silently took the slot — the first
  stayed `enabled: true` in settings while `claude plugin list` reported
  `failed to load`, and its hooks died with no error anywhere. It read as "the
  plugin broke", and cost a full debugging session. Both now live in
  `anaidenko/claude-plugins`, and neither repo carries a `marketplace.json`.
  Note `claude plugin marketplace update` does *not* re-read a changed `name`;
  that needs `remove` + `add`.
- **`git push --tags` pushes only tags, not the branch.** It left v1.1.2–v1.1.5
  on GitHub pointing at commits that had never been pushed, while `main` still
  showed 1.1.1 — so the marketplace kept serving the old version. Use
  `git push --follow-tags`.
- **Never bake a plugin-cache path into the icon bundle.** Updating installs a
  new `<version>/` directory and deletes the old one, so a path fixed at build
  time dies on the next update and the click silently does nothing. Resolve the
  newest `cache/*/claude-notify-resume/*/scripts/` at click time.
- **Old banners carry the command that was current when they were sent.** A
  banner sitting in Notification Centre still runs the *old* click action, so
  clear them before testing a change to it, or you will debug a fix that is
  already in place. `terminal-notifier -remove ALL` covers less than it sounds
  like: `ALL` is every group posted through terminal-notifier — including other
  projects' banners, since they all share the `fr.julienxx.oss.terminal-notifier`
  bundle — while banners from the native bundle (the main path since 1.1.9) are
  not its to remove and `-list ALL` does not even see them. Clear those by hand
  in Notification Centre. Per-session removal is `-remove claude-<session-id>`
  (the group set in `notify-macos.sh`); there is no wildcard.
- **One session can appear twice in `ps`.** The VS Code extension spawns a copy
  with no controlling terminal, printed as `??` and listed *before* the real
  tab, so `{ print $1; exit }` returned a tty no tab can own — the lookup failed
  and every click opened another window next to the session already running.
  Skip ttyless rows (`$1 != "??"`). The test that was meant to cover this
  asserted on its own inline copy of the awk, so it stayed green regardless of
  what the script did; it now lifts the expression out of `open-session.sh`.
- **Sort version directories numerically, not as strings.** The bundle's
  fallback picks the newest installed copy, and `"1.1.10" < "1.1.9"`
  lexicographically — so the first two-digit release quietly routed every
  fallback click into the *previous* version, the stale code the fallback exists
  to escape. Latent from the day the fallback was written; it woke up at 1.1.10.
- **`application "X" is running` lies in the click handler's environment.** It
  answers from the caller's Launch Services session, and both the hook and the
  click run stripped, so it returns `false` for a Terminal that is plainly on
  screen. The cold-start branch then fired on a *warm* start and produced the
  extra empty window it exists to prevent — the bug survived a release because
  the suite stubbed the probe's answer instead of its truthfulness. Use
  `pgrep -x`, which asks the kernel and launches nothing. Note the process is
  `iTerm2` even though the app is `iTerm`; matching the app name finds nothing
  and makes every start look cold.
- **A hook is finished when its *pipes* close, not when it exits.** Claude Code
  reads the hook's stdout/stderr to EOF, and every descendant inherits those
  descriptors — so one blocking grandchild stalls the turn even though
  `notify.sh` returned long ago. That was the 2026-08-26 hang: ~60s of spinner
  on *every* turn, bisected to this plugin alone. The blocked process was
  `terminal-notifier` invoked with `-sender com.claude-code.notify` (the pre-1.2
  icon scheme), caught live in `ps` at 60s+ and still climbing; `sample` showed
  it parked in `-[NSApplication run]` — an AppKit event loop it never leaves,
  because `-sender` makes it wait on a Launch Services round-trip to a bundle
  whose registration had gone stale. Killing that grandchild collapsed the whole
  chain instantly, which is the proof the wait was one-directional. Note the
  suspicion at the time was the *new* native `claude-notify post` path; it was
  innocent — the culprit was the old cache version still on disk. Delivery now
  runs detached with stdio closed (`</dev/null >/dev/null 2>&1 &`), which fixes
  the whole class regardless of which notifier blocks. Test it by asserting the
  pipes close (`… | cat`), never by timing the script's exit — the script exited
  fast in the bug too.

- **The VS Code extension runs `permission_prompt`, but never `idle_prompt`.**
  So the dialog statuses arrive there and `Waiting for you` never does: seven
  days of logs hold no `idle_prompt`, though a matcher-less user hook would
  have logged one. This entry once said the extension skips `Notification`
  hooks by design, from a grep for `Hooks: Notification` that cannot match.
  `Stop` logs as `Hooks: Stop [command hook N] (plugin …)`, but this event as
  `Notification:<type> [command hook N] completed with status N`, with no
  prefix and no plugin name. Grepped that way, extension 2.1.322 ran
  `Notification:permission_prompt` 10 times on 14 and 16 Nov 2026, and each
  banner was delivered. #55875 ("Notification hooks not firing for
  permission_prompt in VS Code extension") was closed as not planned on
  2026-06-30: an issue's state says nothing about the build in front of you.
  Transcripts record no `Notification` event in any host, so read the
  extension's DEBUG log:
  `~/Library/Application Support/Code/logs/<session>/window<N>/exthost/Anthropic.claude-code/Claude VSCode.log`.
  The background-agent and MCP-elicitation statuses are unchecked there.
- **`permission_prompt` is a "still waiting" signal, not "a dialog opened".**
  It fires about 6 s after the dialog appears, and only if it is still open:
  answered within 2–4 s, it never fires, in the CLI and VS Code alike.
  `PermissionRequest` is the instant one. It fires on every dialog shown to a
  human, but not on decisions the auto-mode classifier makes alone. Its hooks
  race the dialog rather than delay it, and only JSON on stdout can change the
  decision; exit 2 does not. Do not add it for banners: it would send an
  instant duplicate for every dialog, even one answered in a second.
- **The pending tool comes from the transcript, not the payload.** A question
  (`AskUserQuestion`) and a plan (`ExitPlanMode`) arrive as plain
  `permission_prompt`, with no tool name. The message text cannot stand in for
  one: VS Code says "…permission to use AskUserQuestion", while the CLI says
  only "Claude needs your permission". So the parser takes the last `tool_use`
  that no `tool_result` answers yet. It is written about 6 s before the hook
  fires. Any other dialog, such as one of several parallel calls, stays
  `Permission needed`.
- **A nested `claude` inherits the session's environment.** Started from inside
  a Claude session, it gets `CLAUDE_CODE_ENTRYPOINT=claude-vscode` and
  `CLAUDE_CODE_CHILD_SESSION=1`, which turns its transcripts off, so a CLI
  experiment silently tests something else. Run it under `env -i`. Its
  folder-trust dialog then defaults to "No, exit", so answer it deliberately.
- **Launch Services can forget the icon bundle, and then every banner is
  refused.** By November 2026 the bundle had dropped out of `lsregister -dump`
  (most likely in the macOS 27.2 update; that part is unproven). It lives in a
  hidden directory that nothing rescans. `usernoted` then refused each post with
  `Failed to find or validate client of identifier com.claude-code.notify`,
  while the binary still exited 0: the hook ran, the plugin showed `enabled`,
  and no banner appeared. `post` now reports through its exit status (3 refused,
  4 switched off by the user), and `notify-macos.sh` re-registers, retries, then
  falls back to `terminal-notifier`. `lsregister -u` reproduces the failure on
  demand. Two traps while diagnosing it: read the verdict with `/usr/bin/log`,
  because in zsh `log` is a builtin that fails silently behind `2>/dev/null`; and
  `notify.sh` missing from the transcripts proves nothing, because of the
  `command hook N` masking above.
- **A finished background agent does not always start a turn.** If the session
  is busy, its result lands mid-turn as a `queue-operation` record, and no
  `peer` or `task-notification` turn follows. So "running" means a launch
  (`toolUseResult.isAsync`) with no `<task-id>` in *any* later record, plus the
  hand-back itself, which twice in the logs came before its `<task-id>`. Replay
  real transcripts by cutting at the turn's last assistant record, not at the
  next turn's start. The next agent's `enqueue` is written before that start,
  and cutting there showed 8 quiet turns where the truth was 47. The same
  mistake, looking for completions only in turn records, once made 72 of 195
  background commands look endless. Searching every record left 16 of 446
  (dev servers, logcat), which is why commands only count since the last
  prompt.
- **`npx <this package>` inside this repo fails with `command not found`.** npx
  sees that the current project *is* `@anaidenko/claude-notify-resume`, so it
  looks for the bin in the local `node_modules/.bin`, which is empty, instead of
  fetching from the registry. Users are unaffected. Try the published installer
  from another directory, or with an explicit version
  (`npx @anaidenko/claude-notify-resume@1.4.0`), which always fetches.

## Keeping this file honest

When a change corrects a wrong assumption — especially one that took an
experiment to settle — add it to the traps above in the same commit. The bar is
"cost real time and is not visible in the code", not "might be interesting":
this file earns its keep only if it stays short enough to read in full.

Two habits that paid off repeatedly here, both worth continuing:

- **Verify the test, not just the code.** After adding an assertion, break the
  fix on purpose and confirm the test fails. Several "passing" tests here proved
  vacuous — one asserted on a `sed` expression that mangled its own input,
  another checked a branch the machine never took.
- **Prefer an experiment to a plausible theory.** `LSUIElement`, the alert
  style, and the notification style were all convincing explanations for the
  click problem. All three were wrong; a two-minute test with `-execute` and no
  `-sender` settled it.

## Verifying a change

```bash
npm test              # macOS, fast
npm run test:linux    # Linux, in Docker
npm run lint          # shellcheck — keep it at zero warnings
```

Both suites run the scripts straight out of the repo, so neither needs the
plugin installed. Add a test with any new failure path — the Linux icon path
was silently broken precisely because nothing asserted on it.

To see a real banner rather than assert on arguments: `npm run notify:demo`.

## Planning a change

For anything larger than a one-file edit, `/plan-task` writes a structured plan to
`.claude/plans/` before any code is touched — see
[.claude/skills/plan-task/SKILL.md](.claude/skills/plan-task/SKILL.md). Plans are
gitignored personal working documents; commit one only when asked.

## Releasing

`/release` ([.claude/skills/release/SKILL.md](.claude/skills/release/SKILL.md))
cuts a version and asks before the push. The tag then publishes to npm and
creates the GitHub Release through `publish.yml`. An npm version is permanent:
never `npm unpublish`, never move a tag npm already has.

## Platform reality

macOS is the developed and daily-used path. Linux is covered by the container
suite, but no banner has ever been observed on a real Linux desktop — the
container has no notification daemon. Windows is deliberately absent rather
than shipped untested; do not add a Windows path that cannot be run.
