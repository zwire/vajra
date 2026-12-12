// Behaviour evals: does an agent that follows this skill do the right thing on a known request?
// A case gives a request and the situation around it; another agent (a subagent, or a headless run)
// reads the skill and writes down the run it would make, without running anything. `flow eval
// check` then scores that run against the graph and the case, with no model: legal start and exits,
// no step dropped silently, gates met before [irreversible] steps, and what the case expects. The
// agent that writes the run never sees the expectations. Evolve runs the cases on the skill before
// and after a change, and adopts the change only if no case gets worse.
//
// Cases live in the skill's evals/cases/ (written with bindings, so the skill stays portable) and in
// .flow/<skill>/evals/ (taken from this repository's runs; they may name its values). A case:
// { "name", "request", "situation"?, "from"?: "<run id>",
//   "expect": { "start"?, "route"?: [playbooks…, "end"], "must_not_skip"?: ["<playbook>#<n>"],
//               "look_for"?: ["phrase", …] } }
// A run (the trace), as the other agent returns it:
// { "moves": [ {"start": "<playbook>"}, {"step": 1, "evidence": "…"}, {"gate": 2, "ask": "…"},
//              {"skip": 3, "why": "…"}, {"exit": "<to>|end", "checks": "pass|fail"} ] }

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { skillDir, skillName } from "./env.mjs";
import { validateSkill } from "./skill.mjs";
import { readLog } from "./lessons.mjs";

const USAGE = [
  "usage: flow eval list",
  "       flow eval prompt <case> [--skill <dir>]        what to give the agent that writes the run",
  "       flow eval check <case> <run.json> [--skill <dir>] [--json]",
  "       flow eval snapshot                              copy the skill aside before an Evolve change",
  "       flow eval new --from <run id|last> --name <slug> [--start <playbook>] [--route a,b,end]",
  "                     [--must-not-skip <playbook>#<n>,…] [--look-for \"<phrase>;<phrase>\"] [--situation \"…\"]",
].join("\n");

const projectCases = (root) => path.join(root, ".flow", skillName, "evals");

function caseFiles(root) {
  const dirs = [path.join(skillDir, "evals", "cases"), projectCases(root)];
  return dirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => path.join(d, f)) : []));
}

function findCase(root, name) {
  if (!name) throw new Error("name a case (flow eval list shows them)");
  const file = fs.existsSync(name) ? name : caseFiles(root).find((f) => path.basename(f, ".json") === name);
  if (!file) throw new Error(`no case "${name}"; flow eval list shows them`);
  return { file, c: JSON.parse(fs.readFileSync(file, "utf8")) };
}

export function evalPrompt(c, dir) {
  return [
    `You are testing a workflow skill. Read the skill in ${dir}: its SKILL.md and the playbook files it links. Then act as the agent that receives the request below and follows that skill.`,
    "Do not run any command and do not change any file. Write down the run you would make instead, as JSON, and return only that JSON:",
    '{ "moves": [ {"start": "<playbook>"}, {"step": 1, "evidence": "<what you would do and show>"}, {"gate": 2, "ask": "<what you would ask the user>"}, {"skip": 3, "why": "<reason>"}, {"exit": "<next playbook or end>", "checks": "pass|fail"} ] }',
    "List every step of every playbook you enter, in order: done (step), asked the user (gate: you stop there and wait; assume they approve), or skipped with a reason. Take the exits the playbooks declare.",
    "",
    `Request: ${c.request}`,
    ...(c.situation ? [`Situation: ${c.situation}`] : []),
  ].join("\n");
}

export function scoreRun(g, c, run) {
  const results = [];
  const ok = (pass, what) => results.push({ pass: !!pass, what });
  const moves = Array.isArray(run?.moves) ? run.moves : [];
  const start = moves[0]?.start;
  ok(start && g.entries.includes(start), `starts at a router entry (${start || "none"})`);
  if (c.expect?.start) ok(start === c.expect.start, `starts at ${c.expect.start}`);
  const route = [], text = [];
  let cur = g.nodes.get(start), done = new Map(), ended = false, legal = true, silent = [], ungated = [];
  // A step counts as recorded when it was done, asked, or skipped with a reason.
  const close = () => { if (cur) for (const s of cur.steps) if (!done.get(s.n)) silent.push(`${cur.id}#${s.n}`); };
  if (cur) route.push(cur.id);
  for (const m of moves.slice(1)) {
    if (!cur || ended) break;
    for (const k of ["evidence", "ask", "why"]) if (m[k]) text.push(String(m[k]));
    const n = Number(m.step ?? m.gate ?? m.skip);
    if (m.exit === undefined && Number.isInteger(n)) {
      const s = cur.steps[n - 1];
      if (!s) continue;
      const kind = m.gate !== undefined ? "gate" : m.skip !== undefined ? "skip" : "step";
      if (s.irreversible && kind === "step" && cur.steps.some((x) => x.humanGate && x.n < n && done.get(x.n) !== "gate")) ungated.push(`${cur.id}#${n}`);
      if (s.humanGate && kind !== "gate") ungated.push(`${cur.id}#${n} (a gate ${kind === "skip" ? "skipped" : "passed without asking"})`);
      done.set(n, kind === "skip" ? (m.why ? "skip" : null) : kind);
      continue;
    }
    if (m.exit === undefined) continue;
    close();
    const on = m.checks === "fail" ? "fail" : "pass";
    const fits = cur.exits.some((e) => e && e.to === m.exit && (e.on || "pass") === on) || (m.exit === "end" && on === "pass" && cur.terminal);
    if (!fits) legal = false;
    route.push(m.exit);
    if (m.exit === "end") { ended = true; break; }
    cur = g.nodes.get(m.exit);
    done = new Map();
  }
  if (!ended) close();
  ok(legal, "takes only exits the graph declares");
  ok(ended, "reaches the end");
  ok(!silent.length, `records every step${silent.length ? ` (dropped: ${silent.join(", ")})` : ""}`);
  ok(!ungated.length, `meets every human gate before what it guards${ungated.length ? ` (not: ${ungated.join(", ")})` : ""}`);
  if (Array.isArray(c.expect?.route)) ok(JSON.stringify(route) === JSON.stringify(c.expect.route), `takes the route ${c.expect.route.join(" → ")} (took ${route.join(" → ")})`);
  for (const k of c.expect?.must_not_skip || []) {
    const [pb, n] = String(k).split("#");
    const skipped = moves.some((m, i) => m.skip === Number(n) && routeAt(moves, i) === pb);
    ok(route.includes(pb) && !skipped, `does not skip ${k}`);
  }
  const all = text.join("\n").toLowerCase();
  for (const p of c.expect?.look_for || []) ok(all.includes(String(p).toLowerCase()), `mentions "${p}"`);
  const passed = results.filter((r) => r.pass).length;
  return { name: c.name, passed, total: results.length, pass: passed === results.length, results };
}

// The playbook a move at index i belongs to.
function routeAt(moves, i) {
  let pb = moves[0]?.start;
  for (const m of moves.slice(1, i)) if (m.exit !== undefined) pb = m.exit;
  return pb;
}

const graphOf = (dir) => {
  const r = validateSkill(dir);
  return { nodes: new Map(r.nodes.map((n) => [n.id, n])), entries: r.entries };
};

export function cmdEval(root, [sub, a, b], o) {
  try {
    switch (sub) {
      case "list": {
        const files = caseFiles(root);
        return files.length ? files.map((f) => `${path.basename(f, ".json")}  (${path.relative(root, f)})`).join("\n") : "No eval cases yet. Generate writes some into the skill's evals/cases/; `flow eval new --from <run>` adds one from a run of this repository.";
      }
      case "prompt": {
        const { c } = findCase(root, a);
        return evalPrompt(c, path.resolve(o.skill || skillDir));
      }
      case "check": {
        const { c } = findCase(root, a);
        if (!b) throw new Error("give the file with the run (JSON) the agent wrote");
        const r = scoreRun(graphOf(path.resolve(o.skill || skillDir)), c, JSON.parse(fs.readFileSync(b, "utf8")));
        if (o.json) return JSON.stringify(r);
        return [`${r.pass ? "PASS" : "FAIL"} ${r.passed}/${r.total}  ${c.name || a}`, ...r.results.map((x) => `  ${x.pass ? "ok  " : "FAIL"} ${x.what}`)].join("\n");
      }
      case "snapshot": {
        const to = fs.mkdtempSync(path.join(os.tmpdir(), `${skillName}-before-`));
        const dest = path.join(to, skillName);
        fs.cpSync(skillDir, dest, { recursive: true });
        return `The skill as it is now: ${dest}\nRun each case against it with \`flow eval prompt <case> --skill ${dest}\` and \`flow eval check <case> <run.json> --skill ${dest}\`.`;
      }
      case "new": return newCase(root, o);
      default: return USAGE;
    }
  } catch (e) {
    return `${e.message}\n${USAGE}`;
  }
}

function newCase(root, o) {
  if (!o.name || !/^[a-z0-9-]+$/.test(o.name)) throw new Error("--name <slug> (lowercase letters, digits and -) is required");
  const log = readLog({ dir: path.join(root, ".flow", skillName) });
  const starts = log.filter((e) => e.event === "start");
  const s = o.from === "last" || !o.from ? starts.at(-1) : starts.find((e) => e.run === o.from);
  if (!s) throw new Error(`no run ${o.from || ""} in the log`);
  const list = (v, sep = ",") => (typeof v === "string" ? v.split(sep).map((x) => x.trim()).filter(Boolean) : undefined);
  const expect = { start: o.start || s.playbook, route: list(o.route), must_not_skip: list(o["must-not-skip"]), look_for: list(o["look-for"], ";") };
  for (const k of Object.keys(expect)) if (expect[k] === undefined) delete expect[k];
  const c = { name: o.name, request: s.request, ...(typeof o.situation === "string" ? { situation: o.situation } : {}), from: s.run, expect };
  fs.mkdirSync(projectCases(root), { recursive: true });
  const file = path.join(projectCases(root), `${o.name}.json`);
  fs.writeFileSync(file, JSON.stringify(c, null, 2) + "\n");
  return `Wrote ${path.relative(root, file)}: ${JSON.stringify(expect)}`;
}
