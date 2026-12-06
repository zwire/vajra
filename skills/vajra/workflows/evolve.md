# Evolve a generated workflow skill

Change an existing generated skill without losing what already works. Copy these steps into your todo list.

## 1. Load the current state

- If the skill's hooks are installed, its own files are protected from the agent. Before you edit, run `node <skill-dir>/scripts/flow.mjs request suspend --reason "<the change>"`, say what you will change, ask the user whether to suspend the rails for it (with your choice dialog or buttons where you have them), and end your turn. When they answer, however they put it, record it with `node <skill-dir>/scripts/flow.mjs answer suspend` or `answer decline`, without asking again. When you are done, run `node <skill-dir>/scripts/flow.mjs unsuspend`.
- Read the skill's `profile.md`, `SKILL.md`, `bindings.md`, `graph.md`, the playbooks named in the request, and the project file `.flow/<name>/project.md`.
- Run `node <skill-dir>/scripts/flow.mjs insights` in the project. It counts, from the run log since the last change, where runs skip steps, fail checks, go back, are abandoned or redone, and which gates never stop anything, and lists what the agent noted. Ground the change in it, whatever started the Evolve.
- Run `node scripts/validate.mjs <skill-dir> --project <project-root>` to confirm the starting point is valid. If it is not, fix the existing errors first and say so.
- Keep the skill as it is now: `node <skill-dir>/scripts/flow.mjs eval snapshot` copies it aside and prints where. Step 6 compares against it, and if the user does not adopt the change you restore from it.
- If the validator reports an outdated `schema`, migrate first: apply each step in [../references/graph-model.md](../references/graph-model.md#schema-versions) from the skill's schema up to the current one, then set `schema` and `generator` in `profile.md`. Record the migration in `## History`.

## 2. Classify the change

| Trigger | Typical change |
|---|---|
| Retro finding ("we keep skipping X", "Y is pointless") | Edit steps; remove or merge a playbook |
| Signals from `flow insights` (the agent offered a review after a run) | Per signal: a lesson that keeps coming back although runs are shown it becomes a step, a check or a sharper "Done when" in its playbook; a step skipped in most runs is dropped or says when it applies; failing checks or runs that go back get evidence or a step where the failure comes in; abandoned or redone runs get a better route or "Done when"; a gate approved every time is the user's call to keep or make a plain step |
| Phase shift (prototype found traction, product entering maintenance) | Change the `journey` axis, add or tighten gates, add hardening or production-readiness playbooks |
| Risk change (first paying customer, regulation, team growth) | Raise the failure-cost axis, raise gate strictness |
| Friction ("too slow", "too many approvals") | Lower gate strictness where failure cost allows; loosen timeboxes; remove gates that guard nothing irreversible |
| New recurring use case | Add one playbook with a route and exits |
| Repeated failure (bugs escaping, rework) | Add a proof requirement or gate exactly where the failure entered |
| New domain area (a vision system added to a robot, hardware arriving) | Add an area to the domain model with its facets; adapt evidence, irreversible commands and rails; add its playbooks |
| Rails too loose or too tight (an irreversible command slipped through, hooks block routine work, approvals get in the way, "I only want the graph") | Follow [Change the enforcement in use](#change-the-enforcement-in-use) |
| The repository changed (a command renamed, a directory moved), or the skill is reused in another repository | Change only the values in `.flow/<name>/project.md`; the skill stays as it is. Add a binding only when a new kind of value is needed |

## 3. Consult

Run [consult.md](consult.md) scoped to the change: grill only the axes, domain areas, facets and playbooks the change touches. For a friction complaint, challenge the necessity of the process involved; for a failure, ask where it entered and what would have caught it.

## 4. Update the profile

Edit `profile.md`: change the affected axis values in the frontmatter and the source table, update `generator` to the current version, and append a dated line to its `## History` section with the reason. Every graph change must trace back to a profile change or a recorded retro finding.

## 5. Apply the smallest graph change

Re-run only the relevant parts of [../references/composition.md](../references/composition.md). Prefer, in order: editing a step, editing an exit condition, editing gate strictness, adding a playbook, restructuring the spine.

Keep playbook ids stable so existing habits, links and run logs keep working. Keep the skill free of repository values: any new command, path or URL is a binding in `bindings.md` with its value in the project file. When a binding is added, add its value to every project file you know of, or tell the user which projects need it; runs there refuse to start until it is bound. When you remove a playbook, redirect every exit that pointed to it.

Bring the runtime up to date as [Update to a new vajra](#update-to-a-new-vajra) says, steps 2 and 4. If a run is active in `.flow/<name>/`, tell the user: a playbook it points to may have changed.

## 6. Validate, render, evaluate

```bash
node scripts/validate.mjs <skill-dir> --write-graph
```

The validator walks every walk in `evals/walks.json` again. A walk that no longer fits means the change broke a route someone relied on: fix the change, or, if the route is meant to go, say so to the user and update the walk with the reason in `## History`.

Add the request that motivated the change as a walk, and, when it came from a run of this repository, as a case: `flow eval new --from <run id> --name <slug>` with the expectations the change is meant to meet (`--start`, `--route a,b,end`, `--must-not-skip <playbook>#<n>`, `--look-for "<phrase>"`). The run ids are in `flow log`.

Then run the behaviour evals (`flow eval list`; take the five most relevant to the change) on the skill before and after it. For each case and each version:

1. `flow eval prompt <case> --skill <dir>` prints the task. Give it to a fresh agent that has not seen this conversation: a subagent where you have one, or a headless run of your agent (`claude -p`, `codex exec`, `copilot -p`). Where you have neither, do it yourself in a separate pass and say so. Save the JSON it returns to a file outside the project.
2. `flow eval check <case> <file> --skill <dir>` scores it, without a model.

Use the snapshot's path as `<dir>` for before and the skill itself for after. The change may be adopted only if every walk passes and no case that passed before fails now. If evals cannot run at all, say so and let the user decide on the walks alone.

## 7. Adopt or roll back

Show the user the change (the diff of the playbooks), the evidence it answers (signals, lessons, the retro finding), and the eval table (each case: before → after), and ask them to adopt it with your choice dialog (Adopt / Roll back). If they roll back, copy the snapshot back over the skill.

When they adopt it, mark the change in the run log with `node <skill-dir>/scripts/flow.mjs record evolve --note "<the change, in a line>" --lessons <id>,<id>`, naming the lessons (`[l…]` or `[c…]` in `flow insights`) the change built into the playbooks. `flow insights` counts from it on, the signals it answered stop coming back, and the lessons it names are no longer shown at the start of runs. Lessons it did not address stay shown. If a signal still shows after enough new runs, the change did not work: say so at the next review.

After a model update, run the cases again on the unchanged skill: a case that newly fails is a signal to review, and one the skill passes only by luck shows a step to sharpen.

## 8. Hand over

Reply with what changed (playbooks added, removed or edited; gates moved), why (the profile change), and the updated Mermaid graph.

## Change the enforcement in use

How much a skill enforces (its hooks and how gates are approved) is never fixed at generation. Change it whenever the user asks, or when the log shows the rails costing more than they protect. This is a consult on the installed skill, grounded in what the rails actually did.

1. **Gather the evidence.** Run `node <skill-dir>/scripts/flow.mjs log --summary` in the project: what the hooks blocked and why, how many gates were asked and how long they waited, and how often the user took the rails off. Find which agents run the hooks (look for `flow.mjs hook` in `.claude/settings*.json`, `.codex/hooks.json`, `.github/hooks/*.json` and `.agents/hooks.json`), and read the profile's `rails`, each playbook's `irreversible` and `writes`, and its `[human-gate]` steps.
2. **Consult** ([consult.md](consult.md)), scoped to enforcement, in one or two rounds of choices pre-set to your recommendation. Ground each question in the evidence ("the hooks blocked 14 edits outside `writes` in ship, all harmless: drop its `writes`?"). Typical questions:
   - The level: `none` (the graph only), `advisory`, `standard` or `strict` ([../references/rails.md](../references/rails.md#rails-levels)).
   - Per guard: keep, narrow or drop each `irreversible` pattern and `writes` limit that blocked work or let something through.
   - Per gate: keep it as a gate, turn it into a plain step, or move it to where the risk is.
   - The agents the hooks run for, and the scope (shared or personal settings).
   Challenge both directions: what went wrong without a rail, and what a rail cost without catching anything.
3. **Apply.** If hooks are installed, the skill's files are protected: suspend the rails as in step 1 (the user can also just say so). Change `rails` and the playbooks' frontmatter, add a dated `## History` line with the evidence and the choice, and validate. Then run `node <skill-dir>/scripts/flow.mjs install --harness <agents>` with the same `--scope`: install follows the level, so it writes the hooks for a level above `none` and removes this skill's hooks (and nothing else) at `none`. Run `unsuspend` if the hooks remain.
4. **Hand over.** Say what is enforced now, what no longer is, and how to change it again (ask for it in Evolve).

## Update to a new vajra

When vajra itself has been updated, each skill generated by an older vajra still carries the older runtime and may be on an older schema. The validator finds both: it warns when the skill's `scripts/` differ from this vajra's and errors on an older `schema`. Run it on every generated skill in the project (each has a folder under `.flow/`) whenever vajra is invoked there, and offer the update when it reports either. If the skill's `generator` names a newer vajra than this one, update vajra instead.

vajra owns only the runtime in `scripts/`. The router, playbooks, profile, principles and bindings are the user's, and `.flow/` is the project's: never regenerate them from the templates, and keep every value in the project file.

1. Suspend the rails as in step 1, naming the update as the change.
2. Replace `scripts/flow.mjs`, `scripts/validate.mjs` and `scripts/lib/` with this skill's copies, and delete any file in the skill's `scripts/lib/` that this skill no longer has. If the router's `[human-gate]` rule in `SKILL.md` is still an older template's wording, replace that one line with the current one from [../templates/router.md](../templates/router.md); leave it alone if the user changed it. If the router does not record runs yet (no `flow record` in `SKILL.md`), offer to add the recording lines of the current template for its `rails` level, so the skill can learn from its use.
3. If the schema is older, apply the migration steps in [../references/graph-model.md](../references/graph-model.md#schema-versions) in order. They edit the user's files in place; keep their wording wherever a step does not require a change. When a step adds a binding, ask the user for its value.
4. If hooks are installed (the agents' settings run `scripts/flow.mjs hook`), rerun `node <skill-dir>/scripts/flow.mjs install` with the same `--harness` list and `--scope`, and add `--mcp` if it was registered. Install replaces only its own entries, so new hook events take effect.
5. Validate with `--project` until clean, set `generator` in `profile.md` and add a dated `## History` line naming the vajra version, then unsuspend.
6. Tell the user which skills were updated and what changed for them (from vajra's release notes or the migration steps), and whether an active run needs attention.
