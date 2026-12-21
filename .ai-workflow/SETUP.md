# CourtVision: Claude plan + code → Codex review

This is a local, on-demand pipeline. Give it one task; it works directly in this checkout, prepares dependencies, records baseline checks, asks one Claude session to write a plan and then implement it, runs checks, and asks Codex (`codex exec review`, its built-in code review) to review the actual changes. Claude can address findings up to twice. It leaves the changes uncommitted for you to review in your editor, plus the evidence.

There are two workflows:

- **Feature workflow** (default): setup → baseline → Claude plan + code → checks → Codex review → Claude fixes.
- **Bug workflow** (`--bug`): setup → baseline → **Codex diagnosis** → **reproduction checks** → Claude plan + code → checks → Codex review → Claude fixes. Codex tests and reviews the code to find what causes the error before anyone plans a fix.

## Start on this Mac

The files are installed in `/Users/mohandixit/Documents/GitHub/CourtVision/.ai-workflow/`.

1. Open Terminal. Run `claude` and sign in with the Claude Pro subscription. Codex is already signed in with ChatGPT. If needed elsewhere, run `codex login` and choose ChatGPT sign-in.
2. Check both accounts' usage/billing settings. Turn off optional paid extra usage or automatic credit purchases if you want subscription-only spending. The runner removes standard API-key environment variables and has no API fallback, but cannot change or guarantee your account billing settings.
3. Check readiness:

```bash
cd /Users/mohandixit/Documents/GitHub/CourtVision
python3 .ai-workflow/pipeline.py --doctor
```

4. Run a concrete, bounded task. Uncommitted work is fine (see below):

```bash
python3 .ai-workflow/pipeline.py "Fix upcoming-games pagination so page 2 displays games 11–20; add regression coverage."
```

For a bug, add `--bug` and describe what you did, what happened, what you expected, and any error text:

```bash
python3 .ai-workflow/pipeline.py --bug "Player popup game log shows the previous player's games after switching players. Expected: the selected player's games."
```

The run stays on the current branch. To work on a new branch instead, add `--branch`, for example `--branch fix/players-missing-player-id`; the runner creates it and switches to it first. It refuses an invalid name or one that already exists.

You don't need to commit first. If the checkout has uncommitted changes, the runner records them as the starting point: it builds a Git tree of the checkout as it is (tracked and untracked files, not ignored ones) in a throwaway index, so your index, HEAD and files are untouched. Every diff and review then compares against that tree, so they show only what the run changed, and Codex is told not to review or revert your work. If an agent edits a file you had already changed, only its edits appear in the diff. `--branch` and `--base` still need a clean checkout, because they switch branches. Don't edit files in the checkout while a run is going: anything you change then would be counted as the run's.

## The bug workflow

After the baseline checks, Codex runs a diagnosis stage before Claude plans anything:

1. **Testing.** Codex runs the relevant tests and commands to reproduce the failure, then adds a minimal regression test that fails now and will pass once the bug is fixed.
2. **Code review.** Codex traces the code path to find the root cause, and checks callers and similar code that may share the defect.
3. **Report.** Codex writes `diagnosis.md`: symptom and reproduction, root cause with file and line references, evidence, regression tests added, other affected places, fix options, and confidence.

Codex must not fix the bug during diagnosis. If it changes any file outside `test_paths` in the config (`backend/tests/*`, `frontend/tests/*`; only `backend/tests/*` in `config.backend-ml.json`), the run stops. The runner then runs all checks again as `repro.json`; the new regression test is expected to fail there. Claude plans from the diagnosis after checking it against the source, and the reviewer flags a fix that misses the root cause or regression tests that did not fail before and pass after. If Codex cannot reproduce the bug, it says so and the planner sees that.

## Strict scope

Every agent prompt tells the agent to change only what the task asks for: no refactors, cleanups, config changes, or fixes to related code the task did not mention. The planner lists related issues under "Out of scope (not planned)". The reviewer flags unrequested changes as findings to revert and never asks for out-of-scope work, and the implementing Claude skips any review finding that would go beyond the task. Name everything you want changed in the task itself.

## Design specs, starting branches and check scripts

- `--spec path/to/spec.md` copies a design spec into the run folder; Claude (planning and coding) and the Codex reviewer must both follow it.
- `--base <branch>` creates a new branch (named by `--branch`, or `ai/<timestamp>`) from that branch or commit and switches to it before the run.
- Check commands can use `{workflow_dir}`, `{run_dir}` and `{checkout}`, and get `AI_RUN_DIR` and `AI_CHECK_LABEL` in their environment. Put controller-owned check scripts in `.ai-workflow/checks/` and reference them with `{workflow_dir}` so the agents can't edit them. A check that saves PNGs to `$AI_RUN_DIR/screenshots/$AI_CHECK_LABEL/` has them passed to the reviewer.
- The implementer's prompt includes two working rules adapted from the Superpowers skills: work test-first, and never report something as done without running the command that proves it.

## Skills per stage

Codex can't usefully load skills on its own: it has about 1,700 skill descriptions available, overflows its skills budget and drops them all. The runner names exact skills per stage instead. In the config:

- `stage_skills` maps a stage (`diagnose` for Codex, `code` and `fix` for Claude) to a list of skill folders.
- `review_skills` lists skill folders for the Codex review.

Each folder must contain a `SKILL.md`. Before creating a run, the runner checks that every listed folder exists, and stops with the missing path if one doesn't. (Plugin version folders such as Superpowers' `6.4.2` change when the plugin updates.) It then copies each folder into `skills/` in the run folder. Every agent reads the skills from there, and the run keeps a record of exactly what it used. Prompts tell the agents that nobody is available to answer a skill's questions, and that the workflow's own rules (strict scope, no commits, no new dependencies, output format) override any skill.

Left out on purpose:

- `using-superpowers`, which would make Codex search every skill.
- `brainstorming`, `writing-plans` and `requesting-code-review`, because Claude plans and Codex reviews.
- `using-git-worktrees`, `finishing-a-development-branch`, `subagent-driven-development` and `dispatching-parallel-agents`, which conflict with the runner.
- `scroll-experience`, which is built around GSAP, a library these projects don't use.

The `~/.agents/skills` folders are community-written; read a skill before adding it.

| Stage | Skills |
| --- | --- |
| Bug diagnosis | Superpowers `systematic-debugging`, `test-driven-development` |
| Coding | Superpowers `test-driven-development`, `verification-before-completion`; `frontend-design`, `design-system`, `design-spatial`, `fixing-motion-performance` from `~/.agents/skills` |
| Fix rounds | Superpowers `receiving-code-review`, `verification-before-completion`; `fixing-motion-performance` |
| Review | `review-animations`, `fixing-accessibility` from `~/.agents/skills` |

The design skills only cover mechanics (tokens, spacing, motion performance, accessibility), not a visual style. They were chosen because they assume no CSS framework or animation library. Skills built around Tailwind, Framer Motion, shadcn or GSAP (`design-taste-frontend`, `high-end-visual-design`, `minimalist-ui`, `baseline-ui`) were left out, and so was `web-design-guidelines`, which fetches its rules from the web at runtime. The design system they apply is in `frontend/docs/design-system.md`; pass it with `--spec`.

The animation skills used in Atlas (`fixing-motion-performance`, `review-animations` in `~/.agents/skills`) are optional here; add them to `stage_skills` and `review_skills` for animation-heavy tasks.

## What a run does

1. Creates the run folder `CourtVision-ai-runs/<timestamp>/` alongside CourtVision for evidence. The work itself happens in this checkout, on the current branch (or a new one with `--branch`/`--base`).
2. Runs the configured `setup` commands in the checkout (`npm ci` in `frontend/`, which reinstalls `node_modules`, and `backend/.venv`). This requires network access; stop a running Vite dev server first if `npm ci` disturbs it.
3. Records baseline results for every configured check.
4. One Claude session plans and implements. It first reads the code and writes `plan.md` (acceptance criteria, files, tests, out-of-scope notes) into the run folder, then implements it; the run stops if no plan was written. Fix rounds follow the saved plan. The session edits the checkout with Read, Glob, Grep, Edit and Write plus an allow-listed shell (`claude_bash` in the config; defaults to npm, node, npx, the venv Python, `git diff`, `git status`, `git rm` and `ls`; deletions go through `git rm` so only tracked files can be removed and Git can restore them). It runs in `dontAsk` mode, so anything outside that list is denied rather than prompting; denials are appended to its report. It must add or update tests for everything it builds or changes (the plan lists them, and the reviewer treats missing tests as a finding).
5. The controller runs configured checks and saves logs. Codex runs `codex exec review` in a read-only sandbox with instructions naming the task, plan, diff, new files and check results. Codex review prints findings as `- [P0..P3] title — file:line`; the controller parses those. P0–P2 block approval, P3 nits are recorded as `non_blocking` (change the cut-off with `review_block_priority`). An empty review stops the run instead of counting as approval. (`codex review --uncommitted` cannot take custom instructions, and review mode ignores `--output-schema`, which is why the prompt names the diff and the result is parsed from text.)
6. Up to two fix/review rounds run. Success requires both zero unresolved review findings and every required check passing. Otherwise the run ends with `needs-attention` and exit code 2.

Claude runs in safe mode with edit tools and the allow-listed shell. Its hooks, plugins and custom instructions are disabled by that mode; prompts explicitly ask it to read applicable AGENTS.md/CLAUDE.md. The implementer is instructed not to commit/push/merge/deploy. No controller step performs these actions. This is a personal local development workflow, not a hostile-code sandbox or proof of correctness. Run it only against projects you trust.

## CourtVision verification

Two configs ship with CourtVision:

- `config.json` (default, full stack): `npm --prefix frontend test`, `npm --prefix frontend run build`, `npm --prefix frontend run lint`, and the offline backend suite (`python -m unittest discover -s backend/tests -t backend`).
- `config.backend-ml.json` (model work): the backend suite plus a fast `backend/scripts/evaluate_model.py` smoke run. Use it with `--config .ai-workflow/config.backend-ml.json`.

All checks pass on the current code, so a failing check after a run means the run broke something. Backend tests are offline (no Postgres, no live NBA services). These checks do not cover live NBA integrations or real model quality; avoid automatically running scripts that hit live services or retrain models. An AI review is useful evidence, not a guarantee.

## Progress, interruptions, and review

The terminal prints the run folder. It contains:

- `state.json`: task, mode (`feature` or `bug`), configuration snapshot, `head` (the commit the run started on), `base` (the same commit, or the tree of your uncommitted work), branch and checkpoint.
- `diagnosis.md`, `diff-diagnosis.patch`, `diff-diagnosis-new-files.txt`, `repro.json`: bug mode only.
- `plan.md`: Claude's plan, written by the coding session before it edits code.
- `baseline*.log` / `checks-*.log`: check evidence.
- `code.log`, `code.md`, `fix-*.log`: implementation output.
- `diff-*.patch`, `diff-*-new-files.txt`: everything the run changed since it started (new files included), and the list of files it created.
- `review-*.result.json`: review verdict and findings.

A timeout, CLI error, malformed review or usage-limit error stops the run. There is no busy retry, account switching, or API fallback. After the issue is resolved:

```bash
python3 .ai-workflow/pipeline.py --resume /absolute/path/to/CourtVision-ai-runs/RUN_FOLDER
```

Inspect partial edits first: resuming repeats the interrupted stage, so model work is not guaranteed exactly once. The runner prevents two processes from resuming the same run simultaneously. After the two fix rounds are exhausted, `needs-attention` is terminal; inspect and address it manually or launch a new scoped task. Completed runs are not re-reviewed on resume.

Review the run's changes in your editor before committing. If you started with uncommitted work, `git diff` shows yours and the run's together; the run's own are in its latest `diff-*.patch`. To throw a run away, discard its changes with Git. Logs are retained separately in the run folder. There is no automatic cleanup or scheduler. Runs started before this change left worktrees under `CourtVision-ai-runs/*/checkout`; remove those with `git worktree remove` once their work is preserved.

## Reuse in another repository or machine

1. Install Git, Python 3.10+ (macOS/Linux), Node/npm if the project needs them, Codex CLI and Claude Code. Sign in using the subscriptions.
2. Copy `pipeline.py`, `config.json`, `SETUP.md` and optionally `test_pipeline.py` into the other repository's `.ai-workflow` directory.
3. Edit `config.json` for that project. `setup` is a list of dependency-install commands; `checks` lists commands, names, whether they are required, and an optional `cwd` relative to the checkout. `test_paths` lists the globs the bug diagnosis may edit. Commands are argument arrays, not shell strings. Wildcards in check arguments are expanded by the runner. Use executable scripts for complex shell logic.
4. Replace CourtVision's constraints with that project's requirements. Include at least one meaningful required check. Choose offline tests when possible. Keep `max_fix_rounds` between 0 and 2.
5. CourtVision's configs use `claude_model` `opus`, and Codex `gpt-6-astra` with high reasoning effort for diagnosis and review. `codex_reasoning_effort` can be one value for every Codex stage or a map per stage; both repos use `{"diagnose": "high", "review": "high"}`. The runner starts Codex with `--ignore-user-config`, so `~/.codex/config.toml` is not read; set the model and effort in the config. Leaving `codex_model` or `codex_reasoning_effort` `null` falls back to the Codex CLI default, which is a different model with no reasoning. Larger models and higher effort use more of your allowance, and neither paid plan guarantees unlimited automatic runs.
6. Run the offline controller tests and readiness check:

```bash
python3 .ai-workflow/test_pipeline.py
python3 .ai-workflow/pipeline.py --doctor
python3 .ai-workflow/pipeline.py "Your task with acceptance criteria"
```

You can instead keep one shared copy and supply explicit paths:

```bash
python3 /path/to/pipeline.py \
  --repo /path/to/another-repo \
  --config /path/to/that-project-config.json \
  "Your task"
```

On a different machine, sign in again; do not copy tokens. The script uses macOS/Linux process groups and file locking; on Windows use WSL. Keep the machine awake and the terminal process alive while a task runs. There is no separate hosted service.

Example configuration for a Python project (adjust interpreter/dependencies):

```json
{
  "max_fix_rounds": 2,
  "agent_timeout_seconds": 1800,
  "check_timeout_seconds": 300,
  "setup": [
    ["python3", "-m", "venv", ".venv"],
    [".venv/bin/python", "-m", "pip", "install", "-r", "requirements-dev.txt"]
  ],
  "checks": [
    {"name": "Unit tests", "command": [".venv/bin/python", "-m", "pytest", "tests/unit"], "required": true}
  ],
  "constraints": "Preserve public API compatibility. Use offline tests.",
  "claude_model": null,
  "codex_model": "gpt-6-astra",
  "codex_reasoning_effort": {"diagnose": "high", "review": "high"}
}
```

## Subscription and CLI references

- [Codex with ChatGPT plans](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)
- [Claude Code with Pro or Max](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-or-max-plan)
- [Claude scripted runs](https://code.claude.com/docs/en/headless)
- [Codex CLI](https://developers.openai.com/codex/cli/)

This setup uses `claude -p` without `--bare`: the currently documented bare mode does not read subscription login. CLI behavior can change; re-run the doctor and offline tests after upgrades, and consult the docs if authentication or flags change.

## Validation performed during setup

Offline integration tests use fake AI executables and real temporary Git repos to verify in-place runs, repair-loop limits, failed-check gating, empty-review rejection, review-finding parsing (P3 nits non-blocking), Claude plans and implements in one session (plan written, missing plan stops the run, older runs at the `plan` stage resume as `code`)/Codex-reviews wiring, dirty-source handling, checkpoint resumption, per-check `cwd`, strict-scope prompts, and the bug workflow (diagnosis before planning, the test-paths guard, empty reports). No live model task has been run: Claude Code still requires subscription sign-in, and no implementation task was supplied. The offline tests validate controller behavior, not model quality or live-provider availability.
