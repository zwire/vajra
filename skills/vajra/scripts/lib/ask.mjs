// Choice dialogs the agent shows the user while a question waits for them: Claude Code's
// AskUserQuestion, Copilot's ask_user (which its hooks report under that name), Codex's
// request_user_input and Antigravity's ask_question. A dialog is known by its shape, not its name: a question with options or
// choices to pick from, alone or in a list of questions. The user's pick is kept like a message they sent, so the agent can record it
// with `flow answer`. The agent writes the question, but only the dialog fills in the answer, so:
//   - a dialog that already carries answers is refused while a question waits;
//   - a pick is kept only for the one call the pre-tool hook saw without answers (matched by its
//     tool_use_id, or the next result when the agent sends none), so a payload the agent could shape some other way never counts;
//   - a dialog that resolved itself (an idle timeout) is no pick.
// A dialog this does not recognise (another agent, a changed payload) keeps nothing; the user's
// reply in the chat still counts.

import { toolInput } from "./tools.mjs";

const asks = (q) => !!q && typeof q === "object" && typeof q.question === "string" && (Array.isArray(q.options) || Array.isArray(q.choices));
const isAsk = (input) => {
  const ti = toolInput(input);
  return asks(ti) || (Array.isArray(ti.questions) && ti.questions.length > 0 && ti.questions.every(asks));
};
// Every string under a value: Claude Code answers { question: label }, Codex { id: { answers: [label] } }.
const strings = (v, key = "") => (typeof v === "string" ? (v.trim() ? [key ? `${key}: ${v.trim()}` : v.trim()] : [])
  : Array.isArray(v) ? v.flatMap((x) => strings(x, key))
  : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => strings(x, k === "answers" ? key : k)) : []);
const callId = (input) => input.tool_use_id || input.toolUseId || null;
const waiting = (state) => !state.suspended && !!(state.request || state.run?.awaiting);

// Before the dialog shows: { deny } to refuse it, { save: true } when it is recorded, or null.
export function beforeAsk(input, state) {
  if (!isAsk(input) || !waiting(state)) return null;
  const ti = toolInput(input);
  if (ti.answers && typeof ti.answers === "object" && Object.keys(ti.answers).length) {
    return { deny: "this dialog already carries answers, and a question waits for the user. Only the user answers it: ask again without `answers`." };
  }
  // Copilot sends no call id: the next result of this tool is the one the hook saw.
  state.asked = callId(input) || "next";
  return { save: true };
}

// After the dialog: the user's picks for the recorded call, as "question: answer" lines, or null
// when the call is not the recorded one.
export function afterAsk(input, state) {
  if (!isAsk(input) || !state.asked || (callId(input) || "next") !== state.asked) return null;
  state.asked = null;
  let res = input.tool_response ?? input.toolResponse ?? input.tool_result ?? input.toolResult;
  if (typeof res === "string") { try { res = JSON.parse(res); } catch { res = null; } }
  if (!res || typeof res !== "object" || Object.keys(res).some((k) => /auto|idle|time/i.test(k))) return [];
  // Copilot reports the user's answer as the text the tool gives the model.
  const text = res.text_result_for_llm ?? res.textResultForLlm;
  if (!res.answers && typeof text === "string" && /^success$/i.test(String(res.result_type ?? res.resultType ?? "success"))) return text.trim() ? [text.trim()] : [];
  return res.answers && typeof res.answers === "object" ? strings(res.answers) : [];
}
