// Recording how the skill is used, so it can learn from it (see insights.mjs). With `rails: none`
// nothing is enforced and the agent follows the graph by hand; `flow record` only appends to the run
// log what the agent did. On rails, flow start, step, finish and exit already record the run, and
// only `rework`, `note` and `evolve` add to them. These commands never refuse: they record what they
// are given, warn about what looks wrong, and a log that cannot be written is reported, not fatal.

import { now, railsLevel } from "./env.mjs";

export const RECORD_USAGE = [
  "usage: flow record start <playbook> --request \"<one line>\"",
  "       flow record skip <step> --why \"<reason>\"",
  "       flow record exit <to> [--checks pass|fail]      (to: the next playbook, or end)",
  "       flow record abandon --why \"<reason>\"",
  "       flow record rework --note \"<what the user asked to redo, in your words>\"",
  "       flow record note --note \"<friction you hit: a step that did not fit, a missing step>\"",
  "       flow record evolve --note \"<the change made to the skill>\"   (after an Evolve change)",
].join("\n");

const runId = () => `${now().replace(/[-:]/g, "").replace(/\..*/, "")}-${Math.random().toString(36).slice(2, 6)}`;

// Returns the text for the agent. state.trace = { id, playbook } is the run being recorded by hand.
export function cmdRecord(g, state, st, [kind, arg], o) {
  const onRails = railsLevel(g) !== "none";
  if (["start", "skip", "exit", "abandon"].includes(kind) && onRails) {
    return "This skill runs on rails, so flow start, step, finish and exit record the run already; nothing was recorded.";
  }
  const t = state.trace;
  const where = t ? { run: t.id, playbook: t.playbook } : state.run ? { run: state.run.id, playbook: state.run.playbook } : {};
  const known = (id) => (g.nodes.has(id) || id === "end" ? "" : ` (the graph has no playbook "${id}"; recorded as given)`);
  switch (kind) {
    case "start": {
      if (!arg) return RECORD_USAGE;
      if (t) st.log({ event: "abandon", run: t.id, playbook: t.playbook, reason: "a new run was recorded before this one ended", traced: true });
      state.trace = { id: runId(), playbook: arg };
      st.log({ event: "start", run: state.trace.id, playbook: arg, request: o.request || "", traced: true });
      return `Recorded: a run in ${arg}${known(arg)}.`;
    }
    case "skip": {
      const n = Number(arg);
      if (!t || !Number.isInteger(n) || n < 1) return `${t ? "" : "No run is being recorded; record one with `flow record start` first. "}${RECORD_USAGE}`;
      st.log({ event: "skip", run: t.id, playbook: t.playbook, step: n, text: o.why || o.skip || "no reason given", traced: true });
      return `Recorded: step ${n} of ${t.playbook} skipped.`;
    }
    case "exit": {
      if (!t || !arg) return `${t ? "" : "No run is being recorded; record one with `flow record start` first. "}${RECORD_USAGE}`;
      const checks = o.checks === "fail" ? false : o.checks === "pass" ? true : null;
      st.log({ event: "exit", run: t.id, from: t.playbook, to: arg, ...(checks === null ? {} : { checks }), traced: true });
      state.trace = arg !== "end" && g.nodes.has(arg) ? { ...t, playbook: arg } : null;
      return `Recorded: ${t.playbook} → ${arg}${known(arg)}.`;
    }
    case "abandon": {
      if (!t) return "No run is being recorded; nothing to abandon.";
      st.log({ event: "abandon", run: t.id, playbook: t.playbook, reason: o.why || o.reason || "no reason given", traced: true });
      state.trace = null;
      return `Recorded: the run in ${t.playbook} was abandoned.`;
    }
    case "rework":
    case "note":
    case "evolve": {
      if (!o.note) return RECORD_USAGE;
      st.log({ event: kind, ...where, note: o.note });
      if (kind === "evolve") state.insightsHinted = null;
      return kind === "evolve" ? "Recorded: insights now count from this change on." : `Recorded: ${kind}.`;
    }
    default:
      return RECORD_USAGE;
  }
}
