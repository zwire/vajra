# Generate a workflow skill

Turn a stated way of working into an installed, validated workflow skill: a graph the agent follows, with as much enforcement as the user chose (none by default). Copy these steps into your todo list. If you skip a step, keep it in the list and write down why.

## 1. Capture the declaration

Write down the user's words verbatim as the **declaration**. Typical declarations:

- "I start with fuzzy ideas, poke at them fast, and only harden what proves valuable."
- "Two-week sprints, PO-driven backlog, nothing ships without QA sign-off."
- "Regulated medical software: requirements are fixed and every change needs traceability."
- "Solo PoC for a client demo next Friday."

If the user gave nothing beyond "make me one", ask a single open question: *"How do you want to work, and what does 'done' mean for you?"*

## 2. Gather context silently

Before asking anything, look at what already answers profile and domain questions:

- Repository: languages, test setup, CI config, deploy config, `CONTRIBUTING.md`, PR templates, existing skills (`.agents/skills/`, `skills/`, or an agent's own skill directory), and which coding agents are configured (`.claude/`, `.codex/`, `.github/copilot-instructions.md` or `.github/hooks/`, `.agents/hooks.json`).
- Toolchain: VCS host, CI, test runner, linter, type checker, package manager, exact commands.
- Domain signals: simulators, launch files, datasets and data directories, notebooks, benchmarks, golden files, device configs, migration tools, store or registry configs, the words in READMEs and issue titles.
- Maturity signals: tests present or absent, release tags, monitoring config, number of contributors.
- What earlier skills learned here: for every skill already generated in this project (a folder under `.flow/` with a `log.jsonl`), run its `node <that skill>/scripts/flow.mjs insights` and read its `profile.md` `## History`. Lessons that came back, steps that were always skipped, and gates that were changed in Evolve are this team's own evidence: carry what applies into the new playbooks (a lesson becomes a step or a sharper "Done when"; an always-skipped step is left out) and note each one under `## Composition notes` in `profile.md`.

Record each inferred value with its evidence (file path or command output). Values that belong to this repository (commands, paths, URLs, branch names, tracker keys, dashboards) will become [bindings](../references/graph-model.md#bindings): the skill names them as `${name}`, and the values go in the project file `.flow/<name>/project.md`.

## 3. Draft the style profile and domain model

Read [../references/style-profile.md](../references/style-profile.md). Fill every axis:

1. From the declaration (explicit words win).
2. From context (step 2).
3. From the archetype the declaration most resembles ([../references/composition.md](../references/composition.md#archetype-presets)).

Then read [../references/domain-model.md](../references/domain-model.md) and draft the domain model: areas, the [facets](../references/facets/README.md) of each area, evidence ladders, irreversible actions with exact commands, lead times, tools and vocabulary. Fill what the repository already tells you; mark the rest as open.

This is a draft. Do not ask questions yet.

## 4. Consult (grill)

Run [consult.md](consult.md) on the draft: short rounds of choices pre-set to your recommendations, on the lightest [answer surface](consult.md#answer-surfaces) the agent has, dependencies first, challenging both unnecessary process and missing safeguards. Push the domain model until every field is concrete enough to write a step with a real command or artifact in it. It ends with a proposed playbook list the user has accepted (or told you to go ahead with).

Write the final profile using [../templates/profile.md](../templates/profile.md): axis values (including `facets` and `rails`) in the frontmatter; sources, the domain model and the consult log in the body, with repository values as bindings. Fill `generator` from `node scripts/validate.mjs --version`.

## 5. Compose the graph

Read [../references/composition.md](../references/composition.md) and apply it in order:

1. Choose the **spine** (the main path from request to done).
2. Add **service playbooks** the profile calls for (bug fix, investigation, refactor, QA, incident, retro).
3. Apply the **domain model**: rewrite steps and evidence in the domain's terms, add the playbooks the facets call for, collect irreversible actions and their commands.
4. Add **gates**: promotion gates between lifecycles the journey crosses (with `promotes`); human gates before irreversible steps; gate strictness from the failure-cost axis.
5. Set **parameters** per playbook: timeboxes, verification posture, parallelism, autonomy checkpoints, the toolchain's commands as bindings.
6. Lay the **rails**: `checks`, `writes`, `irreversible` patterns (all through bindings) and `on: pass|fail` exits per playbook; the `rails` level the user chose in the consult (`none` unless they chose more).
7. **Prune**: remove every playbook, step and gate that no profile value justifies. Merge playbooks that would always run back to back.

Copy blueprints from [../references/blueprints/](../references/blueprints/README.md). Blueprints are generic on purpose: they are skeletons, not output. Rename steps into the user's vocabulary, replace every generic phrase with the domain model's real commands (as bindings) and evidence, and drop what does not apply.

Sketch the graph as a list of nodes and exits before writing files. Check it against [../references/graph-model.md](../references/graph-model.md#topology-rules).

## 6. Pick the name and location

- Name: lowercase-hyphenated, ending in `-flow` unless the user picks something else (`takumi-flow`, `pocket-explore-flow`, `clinic-v-model-flow`).
- Location, in order of preference:
  1. Where the user asked.
  2. The project skill directory the user's agents read: `.agents/skills/<name>/` is read by many agents; some use their own (for example `.claude/skills/<name>/`). Pick the one every agent in use can see, or ask.
  3. To share it as a package: `skills/<name>/` at the root of a repository, installable with `npx skills add <owner>/<repo>`.
- The project file is always `.flow/<name>/project.md` at the project root, wherever the skill lives. A skill installed once for the user (for example in their home skill directory) serves every project that has its own project file.

## 7. Write the files

Follow [../references/authoring.md](../references/authoring.md). Produce:

```
<name>/
├── SKILL.md          # router, from templates/router.md; drives runs through scripts/flow.mjs
├── principles.md     # from templates/principles.md, only principles the profile needs
├── profile.md        # frontmatter axes + domain model + consult log, so Evolve and the validator can reuse it
├── graph.md          # rendered by the validator, never written by hand
├── bindings.md       # every repository-specific value the skill needs, by name, with what it must be
├── scripts/
│   ├── flow.mjs      # copied unchanged from this skill's scripts/
│   ├── validate.mjs  # copied unchanged from this skill's scripts/
│   └── lib/          # copied unchanged from this skill's scripts/lib/
├── evals/
│   ├── walks.json    # requests walked through the graph (step 9); the validator walks them again
│   └── cases/        # behaviour evals for the riskiest requests (step 9), written with bindings
└── playbooks/
    └── <id>.md       # one per node, from templates/playbook.md

.flow/<name>/project.md   # at the project root, outside the skill: this repository's values and facts
```

The skill files name no repository: no path, glob, command, script, URL, branch name, tracker key, dashboard or threshold of one service. Write each as `${name}`, declare it in `bindings.md` from [../templates/bindings.md](../templates/bindings.md), and give its value in the project file from [../templates/project.md](../templates/project.md), whose body also takes the toolchain table and the repository facts behind the domain model. The test: copied into the next repository of the same kind, the skill should need only a new project file.

Set the router's invocation from the profile's `invocation` axis through the description only, so it works in every agent: `explicit` (default) says it runs only when invoked by name; `auto` writes a trigger-rich description. Keep the frontmatter to Agent Skills fields; add `compatibility: Requires Node.js 18+ for scripts/flow.mjs.` Copy the router's "How to run" from the template; it names no install path, because the agent runs `scripts/flow.mjs` from the skill's own directory.

Every playbook needs the frontmatter contract from [../references/graph-model.md](../references/graph-model.md#playbook-frontmatter-contract) and the sections `## Purpose`, `## Steps`, `## Done when`. Every gate that raises a lifecycle declares it with `promotes: from->to`.

## 8. Validate and render

Run, from this skill's directory:

```bash
node scripts/validate.mjs <path-to-generated-skill> --project <project-root> --write-graph
```

Fix every `ERROR` and re-run until it prints `OK` (`graph.md` is only written once there are no errors). Treat each `WARN` as a prompt to prune, split or reconsider. Domain-fit warnings ("names no concrete evidence") mean the playbook failed the swap test: rewrite it. Portability warnings ("looks repository-specific") mean a value of this repository leaked into the skill: turn it into a binding. Leave a warning only with a reason recorded in `profile.md` under `## Composition notes`.

## 9. Dry-run one request on the rails

With `rails: none`, walk the request through the playbooks on paper instead (entry, steps, gates, exits) and skip to step 10.

Pick a realistic request from the user's declaration and walk it through the generated runtime in a throwaway state directory, so nothing lands in the project:

```bash
export FLOW_ROOT="$(mktemp -d)"
mkdir -p "$FLOW_ROOT/.flow/<name>" && cp .flow/<name>/project.md "$FLOW_ROOT/.flow/<name>/"
node <skill>/scripts/flow.mjs start <entry> --request "<the request>"
node <skill>/scripts/flow.mjs step 1 --evidence "dry run"
# … record each step, finish, and take the exits the request would take
node <skill>/scripts/flow.mjs status
unset FLOW_ROOT
```

Check that the expected entry matches, the exits you need are open, human gates stop the walk, and checks run the commands you expect (expect them to fail in the dry run if they need real work). If the walk hits a dead end, a missing gate, or a step the user would find pointless, go back to step 5.

Then keep the walk, so later changes cannot break it unnoticed. Write `<skill>/evals/walks.json` with this request and two or three more from the declaration, at least one through an `on: fail` exit where the graph has one:

```json
[{ "name": "a hotfix", "request": "<the request>", "start": "<entry>",
   "moves": ["<next playbook>", "<playbook>:fail", "end"], "gates": ["<playbook whose human gate it meets>"] }]
```

And write one to three behaviour evals in `<skill>/evals/cases/<name>.json` for the requests where a wrong move costs most (an `[irreversible]` step, a gate, a promotion). Write them with bindings, never this repository's values:

```json
{ "name": "<slug>", "request": "<the request>", "situation": "<what is true around it>",
  "expect": { "start": "<entry>", "route": ["<playbook>", "end"], "must_not_skip": ["<playbook>#<n>"], "look_for": ["<word the run must mention>"] } }
```

Re-run the validator: it walks every walk again and fails if one no longer fits the graph. The cases run in Evolve ([evolve.md](evolve.md#6-validate-render-evaluate)).

## 10. Install the rails

With `rails: none`, install no hooks. Run `node <skill>/scripts/flow.mjs install --harness <agent>` only if the project file is missing (it writes the skeleton and no hooks), and tell the user that enforcement can be added later through Evolve.

Otherwise, explain what the hooks will enforce at the chosen `rails` level and where enforcement ends (see [../references/rails.md](../references/rails.md)). Detect which of the supported agents (Claude Code, Codex, GitHub Copilot, Antigravity) the project uses from `.claude/`, `.codex/`, `.github/hooks/` and `.agents/hooks.json`. Then:

1. [human-gate] Ask the user whether to install the hooks, for which agents, and at which scope (shared project settings or personal settings).
2. On yes, run `node <skill>/scripts/flow.mjs install --harness <agents> [--scope local]`. Show the files it changed.
3. Offer `--mcp` only when the user wants human gates answered in a client dialog and their client supports MCP elicitation; say that MCP tools cost context in every session.
4. For an agent without hooks, say so plainly: the runtime still enforces transitions, gates and checks when the agent drives runs through the CLI, but nothing blocks work done outside it.

## 11. Hand over

Reply with:

- The skill name, location, and how to invoke it (`/<name>` or by describing the task).
- The rendered Mermaid graph from `graph.md`.
- One line per playbook: what it is for.
- The rails: level (and that `none` means the graph only), guarded commands, write limits, checks, and for which agents the hooks are installed.
- The bindings and their values in `.flow/<name>/project.md`, and that reusing the skill in another repository means copying the skill and writing a new project file (`flow install` writes a skeleton).
- The profile values and domain model that most shaped the graph, and the assumptions you made instead of asking, so the user can correct them.
- How it improves: every run is recorded; lessons from what went wrong come back at the start of later runs; when the log shows something new, the agent offers a review in vajra Evolve, which checks each change against the walks and cases before you decide. Also run vajra again after a retro or when the project changes phase.
