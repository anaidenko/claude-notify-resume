# Changelog

Notable changes to this plugin. Versions follow [semver](https://semver.org);
the `version` field in `.claude-plugin/plugin.json` is what makes an update
reachable to installed copies (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## 1.7.0 — 2026-11-30

### Changed

- `Replied` no longer fires for every background agent or command that reports
  back. Each one that finishes wakes the session, which replies, so delegating
  to agents or waiting on CI used to send a banner per step. Such a reply now
  stays quiet while other background work is still running; the reply after
  the last one, which carries the result, still sends. Commands count only if
  they were started since your latest message. Replies to your own messages
  and every dialog status are unchanged.

## 1.6.1 — 2026-11-17

### Changed

- The npm description now opens with "Claude Code notifications", and the
  keywords add the singular and verb forms and the hosts the click supports,
  so the package turns up when people search npm for those words. The plugin
  itself is unchanged: updating is optional.

## 1.6.0 — 2026-11-16

### Added

- On macOS, the installer also builds the notifier app that gives banners the
  Claude icon and makes them clickable. It builds from the plugin it has just
  installed, so running the installer again after an update rebuilds it too.
  Nobody has to find `setup-macos-icon.sh` in the plugin cache any more. If the
  Xcode Command Line Tools are missing, the installer says how to get them.

- Two new statuses take over from `Permission needed` when the dialog is not
  really a permission request: `Question for you` when Claude asks you
  something, and `Plan ready` when a plan is waiting for your approval. Both
  used to arrive as `Permission needed`. Each one is muted on its own, so
  `MUTE=Permission needed` no longer silences questions or plans. To mute
  those, list `Question for you` or `Plan ready` as well.

### Changed

- `terminal-notifier` is no longer needed on macOS once the notifier app is
  built. Before, without it every banner went through AppleScript, even with the
  app in place, so banners had neither the icon nor a click. It remains the
  fallback when the app is missing or refused.
- The one-time setup banner now copies `npx @anaidenko/claude-notify-resume`
  rather than a path into the plugin cache, which the next update deleted.
- The icon setup prints the System Settings steps only when macOS actually
  refused the test banner.

### Fixed

- Without the Xcode Command Line Tools, the icon setup deleted the existing
  notifier app before discovering it could not build a new one.
- The README said that VS Code sessions get only `Replied`. They also get
  `Permission needed`, and with it `Question for you` and `Plan ready`; only
  `Waiting for you` never arrives there.

## 1.5.0 — 2026-11-16

### Added

- Uninstalling is one command: `npx @anaidenko/claude-notify-resume --uninstall`.
  It removes the plugin, its state and the macOS icon app, which
  `claude plugin uninstall` alone leaves behind. A config file you created is
  kept, and its path is printed.

### Changed

- When the plugin is already up to date, the installer now says so, instead of
  reporting an update it did not make.

## 1.4.0 — 2026-11-16

### Added

- One command installs the plugin: `npx @anaidenko/claude-notify-resume`. It
  adds the marketplace and installs the plugin, or updates it if it is already
  installed. The plugin itself still comes from the marketplace, so an install
  made this way updates like any other.

    If an older install left a marketplace named `anaidenko` that points
    somewhere else, the installer leaves it alone and prints the two commands
    that replace it.

- The plugin is now on npm as
  [`@anaidenko/claude-notify-resume`](https://www.npmjs.com/package/@anaidenko/claude-notify-resume).
  Every release is published from CI with npm provenance, and gets a GitHub
  Release.

## 1.3.3 — 2026-11-14

### Changed

- Clicking a banner from a VS Code session now reopens that session's own tab,
  in the VS Code window it belongs to. Before, the click resumed the session in
  Terminal, which left two copies of the same conversation running side by
  side, each blind to the other's messages.

    This works even when another VS Code window was active. VS Code hands a
    link to its last active window by default, so the plugin records which
    window the session lives in when the banner is sent. If that window has
    closed since, or VS Code has restarted, the click resumes in a terminal
    instead of guessing.

    Banners with the Claude icon need the new notifier: re-run
    `setup-macos-icon.sh` once. Until you do, their clicks open a terminal as
    before. A CLI session in VS Code's integrated terminal, and VS Code
    Insiders, still resume in a terminal.

## 1.3.2 — 2026-11-14

### Fixed

- A click on a fallback banner opens your session in iTerm again if that is
  where Claude Code runs. Since 1.3.0 every such click opened Terminal,
  whatever terminal you used.

    The plugin works out the app it runs under from the hook's parent
    processes. 1.3.0 moved delivery into a detached background process, and
    the lookup moved with it. By the time it ran, the hook had exited, and
    the background process had no parents left to inspect. The lookup now
    happens in the hook itself, before delivery detaches, which adds about
    20 ms.

    This affects banners sent through `terminal-notifier`. A banner from the
    Claude icon bundle has never carried the host app, and its click opens
    Terminal unless `TERMINAL=iTerm` is set in
    `~/.claude/claude-notify-resume.conf`.

## 1.3.1 — 2026-11-14

### Fixed

- Banners no longer stop for good when macOS forgets the icon bundle. After a
  macOS update the bundle can drop out of Launch Services, because it lives in a
  hidden directory that nothing rescans. From then on macOS refused every
  notification it posted, and nothing pointed at the cause: the hook ran, the
  plugin showed as enabled, and the notifier still reported success.

    The notifier now reports a refused post in its exit status, and the hook
    responds by re-registering the bundle and posting again. If macOS still
    refuses, the banner goes out through `terminal-notifier` instead. It lacks
    the Claude icon but is still delivered and clickable. If you switched
    notifications off for Claude Code in System Settings, they stay off: that
    is a choice, and the plugin does not route around it.

    Re-run `setup-macos-icon.sh` once to build the new notifier. Until you do,
    the hook renews the registration before every banner. That covers the same
    failure, but without the `terminal-notifier` fallback.

## 1.3.0 — 2026-08-26

### Changed

- Notifications are delivered from a detached background process, so the hook
  returns as soon as it has parsed the payload. Delivery no longer happens
  before the hook exits — in exchange, nothing the notifier does can hold up
  your session.

### Fixed

- The hook no longer stalls the turn. Every turn hung for about a minute — the
  spinner never settling, `running stop hooks 0/2` in the CLI — until the hook
  timeout cut it loose.

    Claude Code considers a hook finished when its stdout and stderr reach EOF,
    not when the hook exits, and every process the hook starts inherits those
    pipes. So a notifier that blocks keeps the turn open long after
    `notify.sh` itself is done. The blocking process was `terminal-notifier`
    launched with `-sender`, parked indefinitely in an AppKit event loop waiting
    on a Launch Services round-trip to a bundle registration that had gone
    stale.

    Detaching delivery closes those pipes immediately, which retires the whole
    class: whichever notifier blocks, and for whatever reason, the turn ends.
    The hooks also carry an explicit 10s timeout now, as a second line of
    defence rather than the fix.

## 1.2.1 — 2026-08-07

### Fixed

- Renaming a chat now renames its banners. The banner learns the chat's name
  from the transcript's `ai-title` records, but a manual rename is written as a
  different record — `custom-title` — which the parser never read, so every
  banner kept the auto-generated name and told you nothing about which of your
  renamed chats it came from.

    Reading the last title record of either kind would not have been enough:
    after a rename the transcript keeps re-emitting the *old* `ai-title` on
    every turn, behind each `custom-title`. The rename now wins by record type
    rather than by position in the file.

## 1.2.0 — 2026-07-30

Clicking a banner reopens the conversation it came from — reliably, and with
the Claude icon on the banner. Both were true on paper in 1.1.0; getting them
true in practice took the eleven patches below, and they are kept as they were
written rather than tidied into a single claim, because the sequence is the
honest record of what it took.

### Highlights

- **The banner carries the Claude icon and the whole body is clickable.** These
  were mutually exclusive under the old spoofed-`-sender` scheme; a real
  compiled bundle that posts natively (1.1.9) ended the trade-off.
- **A click lands in the session that sent the banner** — each notification
  carries its own id, so an older banner resumes *that* chat (1.1.9).
- **A second click focuses the tab already running the session** instead of
  stacking windows, matched by tty (1.1.0, made to work for editor-hosted
  sessions in 1.1.6 and 1.1.11).
- **Updating the plugin no longer breaks banners already on screen** (1.1.7,
  corrected for two-digit versions in 1.1.11).
- **`MUTE` and a config file** at `~/.claude/claude-notify-resume.conf`, with
  `CLAUDE_NOTIFY_*` overrides (1.1.0).

### The patches, as they happened

#### 1.1.11

##### Fixed

- Clicking a banner from an editor-hosted session now focuses the tab that is
  already running it, instead of opening a second window beside it. The VS Code
  extension spawns a copy of the session with no controlling terminal, which
  `ps` prints as `??` and lists ahead of the real tab; the lookup took the first
  match, so it searched for a tty that cannot own a tab, found nothing, and fell
  through to opening a window. This is what 1.1.10's cold-start fix was reaching
  for and missed — that fix was real, but it addressed a different branch.
- A fallback click no longer lands on an older release. The newest installed
  version was chosen by string order, which puts "1.1.10" before "1.1.9" — so
  the first two-digit release sent every fallback click into the previous
  version's code. Versions are now compared numerically.

#### 1.1.10

##### Fixed

- Clicking a banner while the terminal was already open no longer leaves an
  extra empty window behind. The cold-start guard asked
  `application "Terminal" is running`, which answers from the caller's Launch
  Services session and reports `false` for a visible Terminal whenever the
  caller's environment is stripped — as the click handler's is. Every warm
  click therefore took the cold-start branch and opened the very window that
  branch exists to prevent. The probe is now `pgrep`, which asks the kernel.
- The same guard for iTerm never matched at all: the process is `iTerm2` while
  the app is `iTerm`, so every iTerm start looked cold.

#### 1.1.9

The icon and the click are no longer enemies.

##### Changed

- **The icon bundle is now a real, compiled app** (`scripts/claude-notify.swift`,
  built by the setup script — needs the Xcode Command Line Tools). It posts
  notifications natively and receives clicks as its own delegate, so a banner
  carries the Claude icon **and** the whole body is clickable. The spoofed
  `-sender` scheme it replaces swallowed the body click by design and failed
  four different, undocumented ways in one day of debugging.
- Each notification carries its own session id, so clicking an older banner
  resumes *that* session — the shared-state race is gone, and with it the
  known limitation.

##### Fixed

- Opening a session when the terminal was not running no longer produces a
  pair of windows (the startup window plus ours) — the command runs in the
  startup window instead.
- A banner posted before a plugin update and clicked after it still resumes:
  the click handler falls back to the newest installed version when the
  recorded path is gone.

#### 1.1.8

##### Changed

- The folder-only `TERMINAL=vscode` mode is gone. Opening a folder and copying a
  command to the clipboard is not resuming a conversation, and a session hosted
  in VS Code already resumed in a real terminal — so the mode only existed to be
  a worse version of the default.

##### Added

- Tests for the click handler (`test/open-session-suite.sh`, wired into
  `npm test` and CI) — the path where the last two bugs hid, previously covered
  only by hand.

#### 1.1.7

##### Fixed

- **Updating the plugin no longer breaks the banner click.** The icon bundle had
  the plugin path baked in at build time, and an update installs a new version
  directory and removes the old one — so after any update the click pointed at a
  file that no longer existed and did nothing. The bundle now resolves the
  newest installed version when it runs.

#### 1.1.6

Fixes from an independent review.

##### Fixed

- **Clicking a banner from an editor-hosted session now finds its tab.** The
  VS Code extension spawns `claude --resume=<id>`; the lookup only matched the
  space-separated form, so those sessions never matched.
- **A click no longer does nothing when the session's tab belongs to another
  app** (a different terminal, tmux, or no tty at all) — it opens a new window
  instead of silently activating the app.
- **`CLAUDE_NOTIFY_MUTE=` (empty) now overrides the config file**, which is how
  you switch muting off for a single run; it was being ignored.
- **A `#` inside a quoted config value is kept** instead of truncating the value.
- The icon-setup offer arrives as a banner with the command on the clipboard.
  It used to print to stderr, which Claude Code discards for a hook that exits 0
  — so nobody ever saw it.
- `npm run notify:demo` no longer overwrites the real click target, which made a
  later **Show** on a genuine banner resume a session that never existed.

#### 1.1.5

Documentation only.

- The config file is the single documented way to change settings; the README no
  longer suggests `export`.
- The icon is presented as part of macOS setup rather than a choice to weigh:
  resuming from **Show** is simply how it works.

#### 1.1.4

- The plugin prints the icon-setup command once, with the real path for your
  install, instead of asking the README to describe a versioned cache path.

#### 1.1.3

Documentation only.

- Install and update instructions use the `claude plugin` CLI, which reports
  what it did; the slash-command equivalents are noted alongside.
- Commands name the marketplace (`claude-notify-resume@anaidenko`), so they stay
  unambiguous now that a similarly named plugin exists elsewhere.
- The icon-bundle path picks the newest cached version instead of globbing every
  installed one — with two versions cached, the glob expanded to two paths and
  `setup-macos-icon.sh remove` silently ran the install flow instead.

#### 1.1.2

Documentation only — no change to how the plugin behaves.

- README explains marketplace auto-update, so new versions arrive without
  running two commands by hand.
- Added issue templates.

#### 1.1.1

No functional change — the plugin behaves exactly as 1.1.0.

- CI pins shellcheck 0.11.0 instead of taking Ubuntu's 0.9.0, which disagreed
  about `A && B || C` and failed a lint that was clean locally.
- Added a social preview image.

#### 1.1.0

##### Added

- `MUTE` drops the statuses you would rather not hear about — e.g.
  `MUTE=Replied,Waiting for you` keeps only the banners that need you.
- Settings live in `~/.claude/claude-notify-resume.conf` (see the example file),
  with `CLAUDE_NOTIFY_*` environment variables as one-off overrides.
- Clicking a banner reopens the session in your own terminal — iTerm if that is
  what you use, otherwise Terminal — detected from the process tree when the
  notification is sent.
- A second click focuses the tab already running that session instead of
  opening another window, matched by tty.

##### Changed

- The Claude icon is now the default. It and a clickable banner body cannot
  coexist on macOS (`-sender` swallows the click), so resuming happens through
  the banner's *Show* button; remove the icon bundle for a fully clickable
  banner instead.
- Running Claude Code inside VS Code still resumes into a real terminal: VS Code
  has no scriptable terminal, and resuming the conversation matters more than
  landing in the editor. `CLAUDE_NOTIFY_TERMINAL=vscode` opts into folder-only.

##### Fixed

- The icon bundle is a thin launcher for `open-session.sh` rather than a second
  copy of the same logic, which had already drifted out of step.
- The click handler restores `PATH`, so `code` and `terminal-notifier` resolve
  instead of being reported as missing.
- A vanished session folder is reported instead of opening a terminal on a bare
  `cd` failure.

## 1.0.0 — 2026-07-30

First release.

- Banners titled with the event status — `Replied`, `Permission needed`,
  `Waiting for you`, `Input needed`, and the background-agent pair — and bodied
  with the chat's own AI-generated name, read from the session transcript.
- Click a banner to resume that exact session (`claude --resume`), which keeps
  working after the terminal tab is closed.
- macOS via `terminal-notifier`, with an AppleScript fallback that needs nothing
  installed; an optional bundle supplies the Claude icon.
- Linux via `notify-send`, verified against a real notification daemon over
  D-Bus.
- Every failure path exits 0, so a missing notifier or malformed payload can
  never break a session.
