// Lessons: what went wrong in earlier runs of a playbook and what to do next time, shown when a run
// enters it, so the agent does not repeat a mistake while it waits for an Evolve change. A lesson
// comes from a note or a redo the agent recorded (`--note` what happened, `--next` what to do), or
// from a check that failed (its last line of output). When one happens again the agent records
// `--again <id>`; a lesson that keeps coming back is a signal for Evolve to build it into the
// playbook, and `flow record evolve --lessons <ids>` retires the ones the change built in.

import fs from "node:fs";
import path from "node:path";

const SHOWN = 3;

export function readLog(st) {
  const file = path.join(st.dir, "log.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// A short id that stays the same for the same failing check in the same playbook.
const hash = (s) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36).slice(-4); };
export const checkLessonId = (playbook, cmd) => `c${hash(`${playbook}\n${cmd}`)}`;
export const newLessonId = () => `l${Math.random().toString(36).slice(2, 6)}`;

// Every lesson not yet retired, by id: { id, playbook, text, next, again, at }.
export function lessons(events) {
  const all = new Map(), retired = new Set();
  const at = new Map(); // run → the playbook it is in
  for (const e of events) {
    const pb = e.playbook || at.get(e.run);
    if (e.event === "start") at.set(e.run, e.playbook);
    if (e.event === "exit" && e.to) at.set(e.run, e.to);
    if ((e.event === "note" || e.event === "rework") && e.lesson && pb) {
      all.set(e.lesson, { id: e.lesson, playbook: pb, text: e.note, next: e.next, again: 0, at: e.at, kind: e.event });
    }
    if (e.event === "finish") {
      for (const c of e.checks || []) {
        if (c.code === 0) continue;
        const id = checkLessonId(pb, c.cmd);
        const prev = all.get(id);
        all.set(id, { id, playbook: pb, text: `check failed: ${c.cmd}${c.fail ? `: ${c.fail}` : ""}`, again: prev ? prev.again + 1 : 0, at: e.at, kind: "check" });
      }
    }
    if (e.event === "again" && all.has(e.lesson)) { const l = all.get(e.lesson); l.again++; l.at = e.at; }
    if (e.event === "evolve") for (const id of e.lessons || []) retired.add(id);
  }
  for (const id of retired) all.delete(id);
  return all;
}

// The lessons for a playbook a run just entered, most repeated first, then the latest.
export function lessonsText(g, st, playbook) {
  let list;
  try { list = [...lessons(readLog(st)).values()].filter((l) => l.playbook === playbook); } catch { return ""; }
  if (!list.length) return "";
  list.sort((a, b) => b.again - a.again || String(b.at).localeCompare(String(a.at)));
  const shown = list.slice(0, SHOWN).map((l) => `  [${l.id}] ${l.text}${l.next ? ` → next time: ${l.next}` : ""}${l.again ? ` (came back ${l.again}×)` : ""}`);
  return [
    `Lessons from earlier runs of ${playbook}${list.length > SHOWN ? ` (${SHOWN} of ${list.length})` : ""}. Keep them in mind; if one happens again, record it with \`flow record note --again <id>\`:`,
    ...shown,
  ].join("\n");
}
