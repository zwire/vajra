// Installing the hooks (and, on request, the MCP server) for Claude Code, Codex, GitHub Copilot and
// Antigravity, plus a skeleton of the project's bindings.

import fs from "node:fs";
import path from "node:path";
import { here, skillName, Stop, refuse, relPath } from "./env.mjs";
import { projectFile } from "./bindings.mjs";
import { loadGraph } from "./graph.mjs";

// The runtime is the same for every agent; only the configuration files differ. Each one runs
// hook commands with a JSON payload on stdin and reads a JSON deny on stdout.
// The files are not private to one agent: Copilot CLI (and VS Code's Copilot) also runs the hooks in
// .claude/settings*.json, without CLAUDE_PROJECT_DIR, and Claude Code and Codex run hooks from
// wherever the agent is, which may be a subfolder. So the Claude and Codex commands find flow.mjs
// from the root that node prints (CLAUDE_PROJECT_DIR when Claude Code set it, else git's, else the
// current folder), which reads the same in sh, bash and PowerShell. Copilot's own file runs from the
// root (cwd ".").
const ROOT = `$(node -p "process.env.CLAUDE_PROJECT_DIR||(require('child_process').spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).stdout||'').trim()||'.'")`;

const EVENTS = { "session-start": "SessionStart", "user-prompt": "UserPromptSubmit", "pre-tool-use": "PreToolUse", stop: "Stop" };

const HARNESSES = {
  claude: {
    hooks: (scope) => (scope === "local" ? ".claude/settings.local.json" : ".claude/settings.json"),
    fromRoot: true,
    entry: (command) => ({ hooks: [{ type: "command", command }] }),
    // The user's pick in an AskUserQuestion dialog is kept like a message they sent (lib/ask.mjs); only that tool.
    extra: { "post-tool-use": ["PostToolUse", "AskUserQuestion"] },
    mcp: { file: ".mcp.json", format: "json" },
  },
  codex: {
    hooks: () => ".codex/hooks.json",
    fromRoot: true,
    entry: (command) => ({ hooks: [{ type: "command", command }] }),
    // Codex's choice dialog; its PostToolUse also runs for local function tools.
    extra: { "post-tool-use": ["PostToolUse", "^request_user_input$"] },
    mcp: { file: ".codex/config.toml", format: "toml" },
    note: "Codex runs project hooks once the project is trusted and you have reviewed the hooks with /hooks.",
  },
  // Copilot CLI, cloud agent and VS Code all read .github/hooks/*.json. PascalCase event names
  // select the snake_case payload the hook reads; --agent copilot shapes the output (see runHook).
  copilot: {
    hooks: () => `.github/hooks/${skillName}.json`,
    entry: (command) => ({ type: "command", command, cwd: "." }),
    version: 1,
    // Copilot reports its ask_user tool as AskUserQuestion to hooks in this format.
    extra: { "post-tool-use": ["PostToolUse", "AskUserQuestion"] },
    note: "Copilot CLI runs repository hooks only in a folder you have trusted, and ignores UserPromptSubmit output, so run state is injected only at session start; chat approvals are still recorded.",
  },
  // Antigravity keys its hooks by a name (this skill's) and runs them from the folder of the file,
  // so the command names flow.mjs relative to .agents/. Its prompt hook is PreInvocation; tool
  // events take a matcher, the others a bare list of commands.
  antigravity: {
    hooks: () => ".agents/hooks.json",
    fromHooksDir: true,
    nested: true,
    events: { "session-start": "SessionStart", "user-prompt": "PreInvocation", stop: "Stop" },
    entry: (command, matcher) => (matcher ? { hooks: [{ type: "command", command }] } : { type: "command", command }),
    // Its choice dialog, ask_question.
    extra: { "post-tool-use": ["PostToolUse", "^ask_question$"], "pre-tool-use": ["PreToolUse", "*"] },
    note: "Antigravity runs lifecycle hooks from .agents/hooks.json.",
  },
};

function readJson(file) {
  if (!fs.existsSync(file)) return {};
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { refuse(`${file} is not valid JSON; fix it first`); }
}

export function install(root, o) {
  const names = String(o.harness || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!names.length || names.some((n) => !HARNESSES[n])) throw new Stop(`--harness must list one or more of: ${Object.keys(HARNESSES).join(", ")}`, 2);
  const scope = o.scope || "project";
  if (!["project", "local"].includes(scope)) throw new Stop("--scope must be project or local", 2);
  const script = path.join(here, "flow.mjs");
  const rel = relPath(root, script);
  const relAgents = relPath(path.join(root, ".agents"), script);
  const inRoot = !rel.startsWith("..") && !path.isAbsolute(rel);
  const writes = new Map();
  const report = [];
  const load = (file) => (writes.has(file) ? writes.get(file) : readJson(path.join(root, file)));

  // This skill's hook commands in any form an earlier install wrote; they are replaced, not added to.
  const ours = (c) => typeof c === "string" && /flow\.mjs["']?\s+hook\s/.test(c) && (c.includes(rel) || c.includes(relAgents) || c.includes(script));

  // Install follows the level the user chose, so it is also how the level changes in use: a
  // graph-only skill (`rails: none`) gets its hooks removed, and only its project file is written.
  const graphOnly = (() => { const g = loadGraph(root); return g.ok && (g.profile.rails || "standard") === "none"; })();
  for (const name of names) {
    const h = HARNESSES[name];
    const file = h.hooks(scope);
    const rawTarget = !inRoot ? script : h.fromHooksDir ? relPath(path.join(root, path.dirname(file)), script) : rel;
    const safeTarget = h.fromHooksDir && /^[A-Za-z0-9_./:-]+$/.test(rawTarget) ? rawTarget : JSON.stringify(rawTarget);
    const target = inRoot && h.fromRoot ? `"${ROOT}/${rel}"` : safeTarget;
    const cfg = load(file);
    if (h.version) cfg.version ||= h.version;
    const events = h.nested
      ? (Object.hasOwn(cfg, skillName) && cfg[skillName] && typeof cfg[skillName] === "object" ? cfg[skillName] : (cfg[skillName] = {}))
      : (Object.hasOwn(cfg, "hooks") && cfg.hooks && typeof cfg.hooks === "object" ? cfg.hooks : (cfg.hooks = {}));
    const changed = [];
    const eventMap = h.events || EVENTS;
    for (const [ev, [native, matcher]] of [...Object.entries(eventMap).map(([e, n]) => [e, [n]]), ...Object.entries(h.extra || {})]) {
      const entry = { ...(matcher ? { matcher } : {}), ...h.entry(`node ${target} hook ${ev} --agent ${name}`, matcher) };
      const before = JSON.stringify(events[native] || []);
      const list = (events[native] || [])
        .map((x) => (x.hooks ? { ...x, hooks: x.hooks.filter((y) => !ours(y.command)) } : x))
        .filter((x) => !ours(x.command) && !(x.hooks && !x.hooks.length));
      if (!graphOnly) list.push(entry);
      if (list.length) events[native] = list; else delete events[native];
      if (graphOnly ? before !== JSON.stringify(list) : !before.includes(JSON.stringify(entry))) changed.push(native);
    }
    if (graphOnly) {
      // Leave no file behind that this install would have made and that now holds nothing.
      if (!fs.existsSync(path.join(root, file)) && !writes.has(file)) { report.push(`${name}: no hooks (rails: none)`); continue; }
      if (!Object.keys(events).some((k) => k !== "enabled")) delete cfg[h.nested ? skillName : "hooks"];
      // A file that held only this skill's hooks (Copilot's own) goes with them.
      const empty = Object.keys(cfg).every((k) => k === "version");
      writes.set(file, empty ? null : cfg);
      report.push(`${name}: ${changed.length ? `hooks ${changed.join(", ")} removed from ${file}` : "no hooks"}${empty ? `, ${file} deleted` : ""} (rails: none, the graph only)`);
      continue;
    }
    writes.set(file, cfg);
    report.push(`${name}: ${changed.length ? `hooks ${changed.join(", ")} written` : "hooks already present"} in ${file}${h.note ? ` (${h.note})` : ""}`);

    // MCP is opt-in: tool schemas cost context in every session, and only elicitation adds
    // something the CLI and hooks do not.
    if (!o.mcp) continue;
    if (!h.mcp) { report.push(`${name}: MCP registration is not automated; register \`node ${inRoot ? rel : script} mcp\` in its MCP settings by hand`); continue; }
    const server = { command: "node", args: [inRoot ? rel : script, "mcp"] };
    if (h.mcp.format === "json") {
      const m = load(h.mcp.file);
      m.mcpServers ||= {};
      const fresh = !m.mcpServers[skillName];
      m.mcpServers[skillName] ||= server;
      writes.set(h.mcp.file, m);
      report.push(`${name}: MCP server "${skillName}" ${fresh ? "registered" : "already registered"} in ${h.mcp.file}`);
    } else {
      const file = path.join(root, h.mcp.file);
      const text = writes.get(h.mcp.file) ?? (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
      const header = `[mcp_servers.${JSON.stringify(skillName)}]`;
      const fresh = !text.includes(header);
      writes.set(h.mcp.file, fresh ? `${text}${text && !text.endsWith("\n") ? "\n" : ""}\n${header}\ncommand = "node"\nargs = ${JSON.stringify(server.args)}\n` : text);
      report.push(`${name}: MCP server "${skillName}" ${fresh ? "registered" : "already registered"} in ${h.mcp.file}`);
    }
  }

  // The project's values for the skill's bindings: a skeleton the user fills in, never overwritten.
  const proj = relPath(root, projectFile(root, skillName));
  const declared = Object.entries(loadGraph(root).bindings);
  if (declared.length && !fs.existsSync(path.join(root, proj))) {
    writes.set(proj, [
      "---",
      `# Values of ${skillName}'s bindings for this repository (see the skill's bindings.md).`,
      "# A value is a string, or a list [a, b] for several globs or commands. Empty means unbound.",
      ...declared.flatMap(([k, d]) => [`# ${d}`, `${k}: ""`]),
      "---",
      "",
      "# Project notes",
      "",
      "Facts about this repository the workflow relies on: toolchain, where data and artifacts live, who approves what.",
      "",
    ].join("\n"));
    report.push(`project: wrote ${proj}; fill in every value before the first run`);
  }

  const out = [];
  for (const [file, content] of writes) {
    if (content === null) { if (o["dry-run"]) out.push(`--- ${file}\n(deleted)`); else fs.rmSync(path.join(root, file), { force: true }); continue; }
    const text = typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n";
    if (o["dry-run"]) out.push(`--- ${file}\n${text}`);
    else { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  }
  if (o["dry-run"]) return out.join("\n");
  return `${report.join("\n")}\nRun state lives in .flow/${skillName}/. Commit ${proj}; commit the rest for an audit trail, or ignore .flow/*/state.json, .flow/*/log.jsonl and .flow/*/runs/.`;
}
