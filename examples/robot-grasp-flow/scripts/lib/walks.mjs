// Walk evals: requests walked through the graph, saved in the skill's evals/walks.json when it is
// generated (the dry run) and when Evolve adopts a change (the request that motivated it). The
// validator walks each one again, so a later change that removes an exit, a playbook or a gate a
// walk relied on is caught before it lands. No model and no commands: only the graph is walked.
//
// [{ "name": "a hotfix", "request": "…", "start": "<router entry>",
//    "moves": ["ship", "verify:fail", "ship", "end"],     // each "<to>" or "<to>:fail"
//    "gates": ["ship"] }]                                 // playbooks whose human gate the walk must meet
//
// Only the validator's command line checks walks; the runtime never refuses a run over them.

import fs from "node:fs";
import path from "node:path";

export function checkWalks(dir, nodes, entries, err) {
  const file = path.join(dir, "evals", "walks.json");
  if (!fs.existsSync(file)) return 0;
  let walks;
  try { walks = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { err("evals/walks.json", `is not valid JSON: ${e.message}`); return 0; }
  if (!Array.isArray(walks)) { err("evals/walks.json", "must be a list of walks"); return 0; }
  for (const [i, w] of walks.entries()) {
    const name = `walk "${w?.name || i + 1}"`;
    const fail = (msg) => err("evals/walks.json", `${name}: ${msg}`);
    if (!w || typeof w.start !== "string" || !Array.isArray(w.moves)) { fail("needs `start` (a router entry) and `moves` (a list)"); continue; }
    if (!nodes.has(w.start)) { fail(`starts at "${w.start}", which is no longer a playbook`); continue; }
    if (!entries.includes(w.start)) fail(`starts at "${w.start}", which is no longer a router entry`);
    let cur = nodes.get(w.start);
    const seen = [cur];
    let ended = false;
    for (const m of w.moves) {
      const [to, on = "pass"] = String(m).split(":");
      if (ended) { fail(`moves on after reaching the end (${m})`); break; }
      const legal = cur.exits.some((e) => e && e.to === to && (e.on || "pass") === on) || (to === "end" && on === "pass" && cur.terminal);
      if (!legal) { fail(`${cur.id} has no ${on === "fail" ? "`on: fail` " : ""}exit to "${to}" any more`); ended = null; break; }
      if (to === "end") { ended = true; continue; }
      cur = nodes.get(to);
      if (!cur) { fail(`goes to "${to}", which is no longer a playbook`); ended = null; break; }
      seen.push(cur);
    }
    if (ended === false) fail("does not reach the end");
    for (const pb of Array.isArray(w.gates) ? w.gates : []) {
      const node = seen.find((x) => x.id === pb);
      if (!node) fail(`expects the human gate in ${pb}, but the walk no longer passes through it`);
      else if (!node.steps.some((s) => s.humanGate)) fail(`expects a human gate in ${pb}, which has none any more`);
    }
  }
  return walks.length;
}
