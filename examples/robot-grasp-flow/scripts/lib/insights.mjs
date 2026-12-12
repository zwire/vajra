// What the run log says about the skill itself: where runs skip steps, fail checks, go back, get
// abandoned or redone, and which gates never stop anything. Counted, never judged by a model, so it
// works the same in every agent. It counts from the last `flow record evolve` on, so a change made in
// Evolve starts with a clean slate. Evolve turns the signals into the smallest change to the graph.

import { lessons, readLog } from "./lessons.mjs";

const MIN_RUNS = 3; // below this a rate says nothing
const QUIET_GATE = 8; // a gate approved this many times in a row, never rejected

export function readEvents(st) {
  const all = readLog(st);
  const last = all.map((e) => e.event).lastIndexOf("evolve");
  return all.slice(last + 1);
}

const bump = (m, k, v = 1) => m.set(k, (m.get(k) || 0) + v);

export function analyze(g, events, all = events) {
  const visits = new Map(), skips = new Map(), why = new Map(), checked = new Map(), failed = new Map();
  const back = new Map(), abandoned = new Map(), rework = new Map(), rejected = new Map(), approved = new Map();
  const notes = [];
  const at = new Map(); // run → the playbook it is in
  let blocked = 0, runs = 0;
  const isFailExit = (from, to) => (g.nodes.get(from)?.exits || []).some((e) => e.to === to && e.on === "fail");
  for (const e of events) {
    const pb = e.playbook || at.get(e.run);
    switch (e.event) {
      case "start": runs++; at.set(e.run, e.playbook); bump(visits, e.playbook); break;
      case "skip": bump(skips, `${pb}#${e.step}`); why.set(`${pb}#${e.step}`, [...(why.get(`${pb}#${e.step}`) || []), e.text].slice(-2)); break;
      case "finish": bump(checked, pb); if ((e.checks || []).some((c) => c.code !== 0)) bump(failed, pb); break;
      case "exit":
        if (typeof e.checks === "boolean") { bump(checked, e.from); if (!e.checks) bump(failed, e.from); }
        if (isFailExit(e.from, e.to)) bump(back, `${e.from}→${e.to}`);
        if (g.nodes.has(e.to)) { at.set(e.run, e.to); bump(visits, e.to); }
        break;
      case "abandon": bump(abandoned, pb); break;
      case "rework": bump(rework, pb || "(no run)"); notes.push(`rework in ${pb || "no run"}${e.lesson ? ` [${e.lesson}]` : ""}: ${e.note}${e.next ? ` → next time: ${e.next}` : ""}`); break;
      case "note": notes.push(`note in ${pb || "no run"}${e.lesson ? ` [${e.lesson}]` : ""}: ${e.note}${e.next ? ` → next time: ${e.next}` : ""}`); break;
      case "reject": bump(rejected, `${pb}#${e.step}`); break;
      case "approve": bump(approved, `${pb}#${e.step}`); break;
      case "block-tool": blocked++; break;
    }
  }
  const signals = [], keys = [];
  const add = (key, text) => { keys.push(key); signals.push(text); };
  for (const [k, n] of skips) {
    const [pb, step] = k.split("#");
    const of = visits.get(pb) || 0;
    if (of >= MIN_RUNS && n * 2 >= of) add(`skip:${k}`, `${pb} step ${step} was skipped in ${n} of ${of} runs (${why.get(k).join("; ")}): drop it, or say when it applies.`);
  }
  for (const [pb, n] of failed) {
    const of = checked.get(pb);
    if (n >= 2 && n * 3 >= of) add(`checks:${pb}`, `${pb}'s checks failed in ${n} of ${of} runs: add the step or evidence where the failure comes in.`);
  }
  for (const [k, n] of back) if (n >= 2) add(`back:${k}`, `Runs went back ${k.replace("→", " to ")} ${n} times: catch it earlier in the first playbook.`);
  for (const [pb, n] of abandoned) if (n >= 2) add(`abandon:${pb}`, `${pb} was abandoned in ${n} runs: check its route and its Done when.`);
  for (const [pb, n] of rework) if (n >= 2) add(`rework:${pb}`, `The user asked to redo work from ${pb} ${n} times: its Done when misses what they expect.`);
  for (const [k, n] of rejected) if (n >= 2) add(`rejected:${k}`, `The gate at ${k.replace("#", " step ")} was rejected ${n} times: what it asks is often not ready.`);
  for (const [k, n] of approved) if (n >= QUIET_GATE && !rejected.has(k)) add(`quiet:${k}`, `The gate at ${k.replace("#", " step ")} was approved all ${n} times: it may guard nothing. Making it a plain step loosens enforcement, so only the user decides.`);
  // A lesson shown at the start of runs that still came back is for the playbook itself to fix.
  for (const l of lessons(all).values()) if (l.again >= 2) add(`lesson:${l.id}`, `The lesson [${l.id}] in ${l.playbook} came back ${l.again} times despite being shown ("${l.text}"): build it into the playbook, then pass its id to \`flow record evolve --lessons\`.`);
  if (blocked >= 3) add("blocked", `The hooks blocked ${blocked} tool calls: review the enforcement (flow log --summary).`);
  return { runs, events: events.length, since: events[0]?.at, visits, signals, keys, notes: notes.slice(-5) };
}

export function insightsText(g, st, o = {}) {
  const all = readLog(st);
  const a = analyze(g, readEvents(st), all);
  if (o.export) return JSON.stringify(exportSummary(g, all), null, 2);
  const active = [...lessons(all).values()];
  if (!a.events && !active.length) return "No runs recorded since the last change. Runs are recorded by flow start (on rails) or flow record (without rails).";
  return [
    `Since ${a.since}: ${a.runs} runs; playbooks entered: ${[...a.visits].map(([pb, n]) => `${pb} ${n}`).join(", ") || "none"}.`,
    a.signals.length ? "Signals:" : `No signals yet (a rate needs at least ${MIN_RUNS} runs of a playbook).`,
    ...a.signals.map((s) => `  - ${s}`),
    ...(a.notes.length ? ["What the agent noted:", ...a.notes.map((n) => `  - ${n}`)] : []),
    ...(active.length ? ["Lessons shown at the start of runs:", ...active.map((l) => `  - [${l.id}] ${l.playbook}: ${l.text}${l.next ? ` → next time: ${l.next}` : ""}${l.again ? ` (came back ${l.again}×)` : ""}`)] : []),
  ].join("\n");
}

// One line for the agent when a run ends with a signal it has not heard of yet. A signal whose
// count only grew is not news, so the agent does not ask the user again after every run.
export function insightsHint(g, st, state) {
  let a;
  try { a = analyze(g, readEvents(st), readLog(st)); } catch { return ""; }
  const heard = new Set(state.insightsHinted || []);
  if (!a.keys.some((k) => !heard.has(k))) return "";
  state.insightsHinted = [...new Set([...heard, ...a.keys])];
  return `The run log shows ${a.signals.length} signal${a.signals.length > 1 ? "s" : ""} that this workflow could improve (\`flow insights\`). When this task is done, offer the user a review in vajra Evolve, with your choice dialog where you have one (Review now / Later). Do not change the skill unless they agree.`;
}

// For vajra's maintainers, only when the user chooses to share it: how each playbook has been used,
// in counts. No request, note, lesson text, command, path or domain leaves the project.
export function exportSummary(g, all) {
  const a = analyze(g, all, all);
  const per = (pb) => {
    const node = g.nodes.get(pb);
    const skipped = {};
    for (const e of all) if (e.event === "skip" && (e.playbook === pb)) skipped[e.step] = (skipped[e.step] || 0) + 1;
    return {
      id: pb, kind: node?.kind, lifecycle: node?.lifecycle, steps: node?.steps.length, gates: node?.humanGates,
      entered: a.visits.get(pb) || 0, skipped,
      abandoned: all.filter((e) => e.event === "abandon" && e.playbook === pb).length,
      reworks: all.filter((e) => e.event === "rework" && e.playbook === pb).length,
      lessons: [...lessons(all).values()].filter((l) => l.playbook === pb).map((l) => ({ kind: l.kind, again: l.again })),
    };
  };
  return {
    format: "vajra-field/1", generator: g.profile.generator, rails: g.profile.rails,
    profile: Object.fromEntries(["uncertainty", "failure_cost", "cadence", "team", "verification", "autonomy"].map((k) => [k, g.profile[k]])),
    runs: a.runs, evolves: all.filter((e) => e.event === "evolve").length,
    playbooks: [...g.nodes.keys()].map(per),
  };
}
