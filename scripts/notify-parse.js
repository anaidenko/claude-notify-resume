// Helper for notify.sh — reads a Claude Code hook payload on stdin and prints
// three lines: session id, transcript path, cwd ("-" when a field is absent).
// When the transcript is readable, the chat's name is printed as a fourth
// line: the last `custom-title` record (a manual rename) if one exists,
// otherwise the last `ai-title` (the auto-generated name). A fifth line names
// the tool still waiting on the user, or is empty (see findPendingTool below).
// A sixth line is "1" when finished background work started this turn and
// other background work is still running, or is empty (see
// agentTurnWithOthersRunning).
//
// Kept as a file rather than `node -e` inline: quoting an inline script inside
// shell command substitution silently truncates it.

let raw = "";
process.stdin.on("data", d => (raw += d));
process.stdin.on("end", () => {
    let payload = {};
    try {
        payload = JSON.parse(raw);
    } catch {
        // Malformed payload: fall through to placeholders.
    }

    const clean = value =>
        String(value ?? "")
            .replace(/[\r\n]+/g, " ")
            .trim() || "-";

    const sessionId = clean(payload.session_id);
    const transcript = clean(payload.transcript_path);
    const cwd = clean(payload.cwd);

    // A manual rename appends a `custom-title` record, but the transcript keeps
    // re-emitting the old `ai-title` on every later turn — so the rename must
    // win by record type, not by position in the file.
    let aiTitle = "";
    let customTitle = "";
    let pendingTool = "";
    let agentsRunning = "";
    if (transcript !== "-") {
        try {
            const lines = require("fs").readFileSync(transcript, "utf8").split("\n");
            pendingTool = findPendingTool(lines);
            agentsRunning = agentTurnWithOthersRunning(lines) ? "1" : "";
            for (const line of lines) {
                if (!line.includes("-title")) continue;
                try {
                    const record = JSON.parse(line);
                    if (record.type === "ai-title" && record.aiTitle) aiTitle = record.aiTitle;
                    if (record.type === "custom-title" && record.customTitle) customTitle = record.customTitle;
                } catch {
                    // Skip unparsable transcript lines.
                }
            }
        } catch {
            // Unreadable transcript: fall back to the directory name in notify.sh.
        }
    }
    const title = customTitle || aiTitle;

    process.stdout.write(
        [sessionId, transcript, cwd, title.replace(/[\r\n]+/g, " ").trim(), pendingTool, agentsRunning].join(
            "\n",
        ),
    );
});

// True when this turn was started by background work finishing, not by the
// user, and other background work is still running. Every finished agent or
// command wakes the main session, which replies, so a fan-out of five agents
// used to send five Replied banners, and so did each "waiting for CI" in
// between. Silencing all of them would lose the one that matters: the turn after
// the last task carries the final answer. Any doubt resolves towards sending,
// so a change in the transcript format costs noise, never a missing banner.
function agentTurnWithOthersRunning(lines) {
    return turnStartedByAgent(lines) && runningWork(lines).size > 0;
}

// Who started the turn a user record opens: "agent" for background work (a
// subagent's hand-back is `peer`, a finished task is `task-notification`),
// "user" for anything typed, or null for records that sit inside a turn: tool
// results, and isMeta records without an origin (skill text). A slash command
// carries no origin at all, so it must count as typed rather than be skipped.
function turnOpener(record) {
    if (record?.type !== "user") return null;
    const content = record.message?.content;
    if (Array.isArray(content) && content.length > 0 && content.every(block => block?.type === "tool_result")) {
        return null;
    }
    const kind = record.origin?.kind;
    if (kind) return kind === "peer" || kind === "task-notification" ? "agent" : "user";
    return record.isMeta ? null : "user";
}

function turnStartedByAgent(lines) {
    for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes('"type":"user"')) continue;
        let opener;
        try {
            opener = turnOpener(JSON.parse(lines[i]));
        } catch {
            continue; // Skip unparsable transcript lines.
        }
        if (opener) return opener === "agent";
    }
    return false;
}

// Background work that has not reported back: agents, and shell commands
// started since the user last wrote. A launch is a tool result whose
// toolUseResult says `isAsync` (an agent), `resumedAgentId` (a SendMessage
// waking a finished agent) or `backgroundTaskId` (a command). Work is done once
// its id appears as a `<task-id>` in any later record. When the session is busy
// that record is a queue-operation written mid-turn, not a turn of its own. An
// agent's hand-back counts too, since it occasionally lands before its
// <task-id> does.
//
// Commands are forgotten at each new prompt because a few never report back:
// dev servers, logcat, watchers (16 of 446 in the logs). One of those still
// silences agent replies until the user writes again, but no longer than that.
// Agents are not forgotten: they always report back.
function runningWork(lines) {
    const running = new Set();
    let commands = new Set();
    for (const line of lines) {
        const launch =
            line.includes('"isAsync"') || line.includes('"resumedAgentId"') || line.includes('"backgroundTaskId"');
        const handback = line.includes('"handback"');
        const user = line.includes('"type":"user"');
        if (launch || handback || user) {
            try {
                const record = JSON.parse(line);
                if (turnOpener(record) === "user") commands = new Set();
                const result = record.toolUseResult;
                const agent = (result?.isAsync && result.agentId) || result?.resumedAgentId;
                if (typeof agent === "string" && agent) running.add(agent);
                const command = result?.backgroundTaskId;
                if (typeof command === "string" && command) commands.add(command);
                if (record.origin?.handback) running.delete(record.origin.senderTaskId);
            } catch {
                // Skip unparsable transcript lines.
            }
        }
        if (line.includes("<task-id>")) {
            for (const match of line.matchAll(/<task-id>([^<]+)<\/task-id>/g)) {
                running.delete(match[1]);
                commands.delete(match[1]);
            }
        }
    }
    for (const command of commands) running.add(command);
    return running;
}

// The tool a permission-style dialog is waiting on: the last `tool_use` in the
// transcript, provided no `tool_result` answers it yet. notify.sh needs it to
// tell a question or a plan from a real permission request, and the payload
// cannot say: it carries no tool name, and its message text differs by host
// (VS Code names the tool, the CLI does not). The tool_use is written about 6 s
// before `permission_prompt` fires, so it is always there in time.
//
// Walks backwards from the end and stops at the first assistant record holding
// a tool_use, so even a huge transcript costs a handful of JSON.parse calls.
// Results seen on the way (later in the file) are the answers. Anything that is
// not the last call, such as a parallel call's dialog, gives "" and the banner
// stays "Permission needed", which is what it said before this existed.
function findPendingTool(lines) {
    const answered = new Set();
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        // `"tool_use_id"` does not contain `"tool_use"` (closing quote), so a
        // result line passes only the second test, as it should.
        const hasUse = line.includes('"tool_use"');
        if (!hasUse && !line.includes('"tool_result"')) continue;
        let record;
        try {
            record = JSON.parse(line);
        } catch {
            continue; // Skip unparsable transcript lines.
        }
        const content = record?.message?.content;
        if (!Array.isArray(content)) continue;
        for (const block of content) {
            if (block?.type === "tool_result" && block.tool_use_id) answered.add(block.tool_use_id);
        }
        if (record.type !== "assistant" || !hasUse) continue;
        const uses = content.filter(block => block?.type === "tool_use");
        if (uses.length === 0) continue;
        const last = uses[uses.length - 1];
        if (answered.has(last.id)) return "";
        return String(last.name ?? "")
            .replace(/[\r\n]+/g, " ")
            .trim();
    }
    return "";
}
