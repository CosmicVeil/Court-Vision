#!/usr/bin/env python3
"""Local Claude plan + implementation (one session) -> Codex code review, with an optional
Codex bug diagnosis stage before planning (--bug). Standard library only."""
import argparse
import datetime
import fnmatch
import glob
import json
import os
import re
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import uuid
import fcntl

HERE = Path(__file__).resolve().parent
class Stop(RuntimeError):
    pass


# Shared by every agent prompt: agents change only what the task asks for.
SCOPE = ('''STRICT SCOPE: Change only what the task explicitly asks for. Do NOT change anything
you were not told to change: no refactors, renames, reformatting, cleanups, dependency or config
changes, "while I'm here" fixes, or hardening of related code that the task did not mention.
Similar defects or improvements you notice elsewhere go in your report as suggestions, not edits.
Tests for the requested change are in scope.''')


def save(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, indent=2) + '\n')
    tmp.replace(path)


def environment():
    env = os.environ.copy()
    # Require subscription authentication; never silently use an API credential.
    for key in ('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY',
                'OPENAI_BASE_URL', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK',
                'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_BARE',
                'CLAUDE_CODE_SIMPLE'):
        env.pop(key, None)
    return env


def capture(args, cwd=None, include_stderr=False, env=None):
    p = subprocess.run(args, cwd=cwd, env={**environment(), **(env or {})}, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
    if p.returncode:
        raise Stop(p.stderr.strip() or p.stdout.strip() or str(args))
    return (p.stdout + (p.stderr if include_stderr else "")).strip()


def execute(args, cwd, log, timeout, prompt=None, env=None):
    print(f'Running {log.stem} …', flush=True)
    with log.open('w') as out:
        p = subprocess.Popen(args, cwd=cwd, env={**environment(), **(env or {})}, text=True,
                             stdin=subprocess.PIPE if prompt is not None else subprocess.DEVNULL,
                             stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            p.communicate(prompt, timeout=timeout)
        except (subprocess.TimeoutExpired, KeyboardInterrupt):
            os.killpg(p.pid, signal.SIGTERM)
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()
            raise Stop(f'Interrupted or timed out. See {log}; inspect changes before resuming.')
    return p.returncode


def doctor():
    for tool in ('git', 'codex', 'claude'):
        if not shutil.which(tool):
            raise Stop(f'Missing {tool}. See SETUP.md.')
    if 'ChatGPT' not in capture(['codex', 'login', 'status'], include_stderr=True):
        raise Stop('Codex must use ChatGPT login. Run: codex login')
    try:
        auth = json.loads(capture(['claude', 'auth', 'status']))
    except Stop:
        raise Stop('Claude subscription sign-in needed. Open claude and sign in with your Pro account.')
    # Newer Claude Code versions report subscription logins as 'claude.ai'.
    if not auth.get('loggedIn') or auth.get('authMethod') not in ('oauth', 'claude.ai'):
        raise Stop('Claude subscription sign-in needed. Open claude and sign in with your Pro account.')
    print('Both subscription sign-ins are available. Ensure paid extra usage is disabled in account settings.')


def checks(state, label):
    root, checkout = Path(state['run']), Path(state['checkout'])
    results = []
    for i, item in enumerate(state['config']['checks']):
        cwd = checkout / item.get('cwd', '.')
        # Controller-owned scripts live in the workflow folder, outside the agents' reach.
        places = {'{workflow_dir}': str(HERE), '{run_dir}': str(root), '{checkout}': str(checkout)}
        args = []
        for arg in item['command']:
            for key, value in places.items():
                arg = arg.replace(key, value)
            if glob.has_magic(arg):
                matches = sorted(glob.glob(arg, root_dir=cwd))
                if not matches:
                    raise Stop(f'Check pattern matched no files: {arg}')
                args.extend(matches)
            else:
                args.append(arg)
        log = root / f'{label}-{i}.log'
        code = execute(args, cwd, log, state['config']['check_timeout_seconds'],
                       env={'AI_RUN_DIR': str(root), 'AI_CHECK_LABEL': label})
        results.append({'name': item['name'], 'exit_code': code,
                        'required': item.get('required', True), 'log': str(log)})
    save(root / f'{label}.json', results)
    return results


# Shell commands the implementing Claude may run (Claude Code permission patterns). dontAsk
# mode denies everything else instead of waiting for a human who is not there. Deleting goes
# through `git rm` rather than `rm`: it only removes tracked files, and Git can bring them back.
DEFAULT_CLAUDE_BASH = ['npm *', 'node *', 'npx *', 'backend/.venv/bin/python *',
                       '.venv/bin/python *', 'git diff *', 'git status *', 'git rm *', 'ls *']


def claude_args(state, tools, allowed):
    # No plugins, hooks or MCP servers; only the listed built-in tools.
    args = ['claude', '--safe-mode', '-p', '--permission-mode', 'dontAsk',
            '--tools', tools, '--allowedTools', allowed,
            '--add-dir', state['run'], '--output-format', 'json', '--no-session-persistence']
    if state['config'].get('claude_model'):
        args += ['--model', state['config']['claude_model']]
    return args


def claude_code(state, prompt, name):
    """Claude with edit tools and an allow-listed shell (plan + implementation, and fix rounds)."""
    root = Path(state['run'])
    log = root / f'{name}.json'
    bash = state['config'].get('claude_bash', DEFAULT_CLAUDE_BASH)
    allowed = ','.join(['Read', 'Glob', 'Grep', 'Edit', 'Write'] + [f'Bash({c})' for c in bash])
    args = claude_args(state, 'Read,Glob,Grep,Edit,Write,Bash', allowed)
    if execute(args, state['checkout'], log, state['config']['agent_timeout_seconds'], prompt):
        raise Stop(f'Claude failed. See {log}. Inspect changes before resuming.')
    try:
        payload = json.loads(log.read_text())
    except ValueError as e:
        raise Stop(f'Invalid Claude result in {log}: {e}')
    if payload.get('is_error'):
        raise Stop(f'Claude reported an error. See {log}. Inspect changes before resuming.')
    report = str(payload.get('result') or '').strip()
    # A denied command is not fatal here (Claude can work around it), but the reviewer should know.
    denied = payload.get('permission_denials') or []
    if denied:
        report += '\n\nDenied tool requests:\n' + json.dumps(denied, indent=2)
    (root / f'{name}.md').write_text(report + '\n')


def codex_args(state, name):
    args = ['codex', '-a', 'never', 'exec']
    if name.startswith('review-'):
        args.append('review')
    args += ['--ignore-user-config', '-c', 'forced_login_method="chatgpt"']
    # Diagnosis may add reproduction tests; review only reads.
    args += ['-c', 'sandbox_mode="read-only"'] if name.startswith('review-') else ['--sandbox', 'workspace-write', '--color', 'never']
    args += ['-o', str(Path(state['run']) / f'{name}.md')]
    if state['config'].get('codex_model'):
        args += ['--model', state['config']['codex_model']]
    # --ignore-user-config skips ~/.codex/config.toml, so effort must be set here.
    # A string applies to every stage; a map sets it per stage (diagnose, review).
    effort = state['config'].get('codex_reasoning_effort')
    if isinstance(effort, dict):
        effort = effort.get('diagnose' if name == 'diagnosis' else 'review')
    if effort:
        args += ['-c', f'model_reasoning_effort="{effort}"']
    return args + ['-']


def codex(state, prompt, name):
    root = Path(state['run'])
    if execute(codex_args(state, name), state['checkout'], root / f'{name}.log',
               state['config']['agent_timeout_seconds'], prompt):
        raise Stop(f'Codex failed. See {root / (name + ".log")}. Inspect before resuming.')


# Codex's code review lists each finding as "- [P1] Title — path:line" followed by an
# indented explanation. P0 is the most severe, P3 a nit.
FINDING = re.compile(r'^\s*-\s*\[P([0-3])\]\s*(.+)$')


def parse_review(text):
    """[(priority, finding text)] from a Codex review, duplicates removed."""
    findings, current = [], None
    for line in text.splitlines():
        match = FINDING.match(line)
        if match:
            current = [int(match.group(1)), match.group(2).strip()]
            findings.append(current)
        elif current and line.strip() and line[:1].isspace():
            current[1] += '\n' + line.strip()
        else:
            current = None
    unique = []
    for priority, body in findings:
        if (priority, body) not in unique:
            unique.append((priority, body))
    return unique


def skill_dirs(config):
    """Every skill folder the config names, as {stage: [Path]} plus 'review'."""
    stages = dict(config.get('stage_skills') or {})
    stages['review'] = config.get('review_skills') or []
    return {stage: [Path(os.path.expanduser(entry)) for entry in entries]
            for stage, entries in stages.items()}


def validate_skills(config):
    for stage, folders in skill_dirs(config).items():
        for folder in folders:
            if not (folder / 'SKILL.md').is_file():
                raise Stop(f'Skill for {stage} not found: {folder / "SKILL.md"}. '
                           'Fix the path in the config (plugin version folders change on update).')


def copy_skills(config, root):
    """Copy each skill folder into the run so every agent can read it and the run records what it used."""
    for folders in skill_dirs(config).values():
        for folder in folders:
            target = root / 'skills' / folder.name
            if not target.exists():
                shutil.copytree(folder, target)


def skills_note(state, stage):
    folders = skill_dirs(state['config']).get(stage, [])
    if not folders:
        return ''
    root = Path(state['run'])
    paths = '\n'.join(f'- {root / "skills" / f.name / "SKILL.md"}' for f in folders)
    return (f'''Skills for this stage. Read each SKILL.md in full (and any file it points to in the same
folder) and follow it:
{paths}
These skills sometimes say to ask your human partner. No one is available: state the question in
your report and continue with the safest choice within scope. The workflow's own rules (strict
scope, no commits, no new dependencies, the required output format) override any skill.
''')


def spec_note(state):
    """Points every agent at the design spec when the run has one."""
    if not state.get('spec'):
        return ''
    return (f"Design spec (authoritative for look, behaviour and acceptance criteria): "
            f"{Path(state['run']) / 'spec.md'}\nRead it in full before doing anything else.\n")


def screenshot_note(state, label):
    folder = Path(state['run']) / 'screenshots' / label
    shots = sorted(folder.glob('*.png')) if folder.exists() else []
    if not shots:
        return ''
    return ('Browser check screenshots (Read every image and judge the visual result against the '
            'task and spec; a frozen, blank, overlapping or unreadable frame is a finding):\n'
            + '\n'.join(str(x) for x in shots) + '\n')


# Verification and test-first discipline for the implementer.
DISCIPLINE = ('''Work test-first: for each behaviour, write or update the test, run it and see it
fail for the expected reason, then implement until it passes. Before reporting that anything is
done, run the commands that prove it and quote their actual output; never claim a pass you did
not see. If a check cannot run in your sandbox (for example a browser check that needs to start
a server), say so plainly instead of guessing; the controller runs every configured check after
you finish and returns the results to you.''')


def bug_evidence(state):
    """Diagnosis context shared with the planner, implementer and reviewer in bug mode."""
    if state.get('mode') != 'bug':
        return ''
    root = Path(state['run'])
    return f'''This is a bug fix. Codex diagnosed it before planning:
Diagnosis report: {root / 'diagnosis.md'}
Diagnosis changes (reproduction tests only): {root / 'diff-diagnosis.patch'}
New files added during diagnosis: {root / 'diff-diagnosis-new-files.txt'}
Check results after diagnosis (reproduction evidence): {root / 'repro.json'}
Fix the diagnosed root cause, not only the symptom. Keep the reproduction tests unless they
are wrong; they should fail in repro.json and pass after the fix.
'''


def plan_note(state, name):
    """The first coding session writes the plan itself; fix rounds follow the saved plan."""
    root = Path(state['run'])
    if name != 'code':
        return f"Plan:\n{(root / 'plan.md').read_text()}\n"
    verify = ('Verify the diagnosis against the source before relying on it. If it is wrong or '
              'unconfirmed, say so in the plan and plan from the real cause.\n'
              if state.get('mode') == 'bug' else '')
    return f'''Plan first, then implement. Before editing any project file, read the relevant source
and write your plan to: {root / 'plan.md'}
The plan is the reviewer's checklist. Include: a concise implementation plan, acceptance criteria,
files to change, verification, and the specific tests to add or update (file, cases) so every new
or changed behavior is covered. Identify pre-existing baseline failures separately and flag them
as blockers instead of fixing them. List related issues you notice under
"Out of scope (not planned)" instead of planning them.
{verify}Then implement the plan. If you change course while implementing, update plan.md to match.
'''


def code(state, instructions, name):
    root = Path(state['run'])
    prompt = f'''Work on this task: {state['task']}
Read applicable AGENTS.md and CLAUDE.md. Implement only the requested scope.
{SCOPE}
Add or update automated tests for every behavior you build or change, in the project's
existing test locations and style: cover the main path, edge cases and error handling, and
add a regression test for each bug you fix. Tests must run offline and pass. Never weaken,
skip or delete existing assertions; if one is genuinely obsolete, replace it and explain why.
If something cannot reasonably be tested automatically, say so and why in your report.
Do not commit, push, merge, deploy, modify git history, or change other checkouts.
Do not weaken checks or edit workflow control files. Do not read secrets.
Project constraints: {state['config'].get('constraints', '')}
{DISCIPLINE}
{skills_note(state, 'fix' if name.startswith('fix-') else 'code')}{spec_note(state)}{bug_evidence(state)}{plan_note(state, name)}{instructions}
Run relevant checks and report changes, tests, and limitations honestly.
'''
    claude_code(state, prompt, name)
    plan = root / 'plan.md'
    if not plan.exists() or not plan.read_text().strip():
        raise Stop(f'Claude did not write a plan to {plan}. See {name}.md before resuming.')


def diagnose(state):
    root = Path(state['run'])
    test_paths = state['config'].get('test_paths', [])
    codex(state, f'''Diagnose this bug. Do NOT fix it: {state['task']}
Read applicable AGENTS.md and CLAUDE.md. Work in two parts before anyone plans a fix:
1. Testing: run the relevant existing tests and commands to reproduce the failure. Then add a
   minimal automated regression test, in the project's existing test locations and style, that
   fails now because of this bug and will pass once it is fixed. Tests must run offline.
2. Code review: trace the code path involved and find what actually causes the error. Check
   recent changes, related callers, and similar code that may share the defect.
{SCOPE}
Only add or edit test files ({', '.join(test_paths) or "the project's test directories"}).
Do not change application code, configuration or dependencies. Do not weaken existing assertions.
Do not commit, push, merge, deploy, modify git history, or change other checkouts. Do not read secrets.
Project constraints: {state['config'].get('constraints', '')}
{skills_note(state, 'diagnose')}Baseline check results (before your changes):\n{(root / 'baseline.json').read_text()}
Your final message is the diagnosis report. Use these sections:
- Symptom and how to reproduce it (exact commands and observed output)
- Root cause (file:line references and why it produces the error)
- Evidence (what you ran or read that confirms the cause; say if it is unconfirmed)
- Regression tests added (file, test name, and how they fail now)
- Other places that share the defect or could be affected
- Fix options, recommended option, and risks
- Confidence (high/medium/low) and open questions
If you cannot reproduce the bug, say so plainly and explain what you tried.
''', 'diagnosis')
    report = root / 'diagnosis.md'
    if not report.exists() or not report.read_text().strip():
        raise Stop('Codex produced an empty diagnosis report')
    _, new = snapshot(state, 'diff-diagnosis')
    changed = capture(['git', 'diff', '--name-only', state['base'], worktree_tree(state['checkout'])], state['checkout'])
    files = [f for f in changed.splitlines() if f]
    outside = [f for f in files if not any(fnmatch.fnmatch(f, p) for p in test_paths)]
    if test_paths and outside:
        raise Stop('Diagnosis changed files outside test_paths: ' + ', '.join(outside)
                   + '. Inspect the checkout; diagnosis must not fix the bug.')


def worktree_tree(checkout):
    """The checkout as it is now (tracked and untracked files, not ignored ones) as a Git tree. Built in a
    throwaway index, so the real index, HEAD and working files are never touched."""
    with tempfile.TemporaryDirectory() as tmp:
        env = {'GIT_INDEX_FILE': str(Path(tmp) / 'index')}
        capture(['git', 'read-tree', 'HEAD'], checkout, env=env)
        capture(['git', 'add', '-A'], checkout, env=env)
        return capture(['git', 'write-tree'], checkout, env=env)


def snapshot(state, label):
    root, checkout = Path(state['run']), Path(state['checkout'])
    # Runs from before uncommitted starts had base == HEAD and no 'head'.
    if capture(['git', 'rev-parse', 'HEAD'], checkout) != state.get('head', state['base']):
        raise Stop('Checkout HEAD changed unexpectedly. Inspect the run before continuing.')
    if capture(['git', 'branch', '--show-current'], checkout) != state['branch']:
        raise Stop('Checkout branch changed unexpectedly.')
    # Everything the run changed since it started, new files included. `base` is HEAD, or the tree of the
    # user's uncommitted work when the run started on top of it, so that work is never part of the diff.
    now = worktree_tree(checkout)
    patch = root / f'{label}.patch'
    if execute(['git', 'diff', '--no-ext-diff', '--binary', state['base'], now], checkout, patch, 60):
        raise Stop('Unable to capture diff')
    new = capture(['git', 'diff', '--name-only', '--diff-filter=A', state['base'], now], checkout)
    (root / f'{label}-new-files.txt').write_text(new + '\n')
    return patch, new


def run(state):
    root = Path(state['run'])
    def advance(stage):
        state['stage'] = stage
        save(root / 'state.json', state)
    if state['stage'] == 'setup':
        for i, args in enumerate(state['config'].get('setup', [])):
            if execute(args, state['checkout'], root / f'setup-{i}.log', 600):
                raise Stop(f'Dependency setup failed. See setup-{i}.log.')
        advance('baseline')
    if state['stage'] == 'baseline':
        checks(state, 'baseline')
        advance('diagnose' if state.get('mode') == 'bug' else 'code')
    if state['stage'] == 'diagnose':
        diagnose(state)
        advance('reproduce')
    if state['stage'] == 'reproduce':
        checks(state, 'repro')
        advance('code')
    if state['stage'] == 'plan':
        # Runs started before planning merged into the coding session resume here.
        advance('code')
    if state['stage'] == 'code':
        code(state, 'Baseline results (inspect the logs where needed):\n'
             + (root / 'baseline.json').read_text(), 'code')
        advance('check')
    while state['stage'] in ('check', 'review', 'fix'):
        n = state['round']
        if state['stage'] == 'fix':
            feedback = (root / f'review-{n}.result.json').read_text()
            code(state, f'Address actionable review findings within task scope. Skip any finding that asks\n'
                 f'for changes outside the task, and say which you skipped and why:\n{feedback}\n'
                 + (root / f'checks-{n}.json').read_text(), f'fix-{n + 1}')
            state['round'] += 1
            advance('check')
            n = state['round']
        if state['stage'] == 'check':
            snapshot(state, f'diff-{n}')
            checks(state, f'checks-{n}')
            advance('review')
        if state['stage'] == 'review':
            patch, new = snapshot(state, f'diff-{n}')
            codex(state, f'''Review the changes this run made in this repository (the diff below, new files
included) for this task: {state['task']}
The checkout may also hold the user's own uncommitted work from before the run. It is not part of this
change: review only what the diff shows, and never ask for the user's work to be reverted.
Read applicable AGENTS.md/CLAUDE.md and relevant source. Do not edit anything.
{skills_note(state, 'review')}
Plan: {root / 'plan.md'}
Diff: {patch}
New files (also in the diff):\n{new}
Baseline check results: {root / 'baseline.json'}
Current check results and logs: {root / f'checks-{n}.json'}
{spec_note(state)}{screenshot_note(state, f'checks-{n}')}{bug_evidence(state)}Assess correctness, regressions, security, tests and all acceptance criteria in the plan.
{SCOPE}
Changes the task did not ask for are a finding: ask for them to be reverted.
Never ask for out-of-scope work; mention related issues outside the task in prose only.
New or changed behavior without meaningful automated tests is a finding, as are tests that
would pass without the change or weakened/deleted existing assertions.
A failing required check is a P1 finding unless it also fails in the baseline.
{"For this bug: a fix that does not address the diagnosed root cause, or regression tests that did not fail in repro.json and pass now (without a stated reason), is a finding." if state.get('mode') == 'bug' else ''}
''', f'review-{n}')
            text = (root / f'review-{n}.md').read_text() if (root / f'review-{n}.md').exists() else ''
            if not text.strip():
                raise Stop(f'Codex produced an empty review; refusing to treat it as approval. See review-{n}.log.')
            block = state['config'].get('review_block_priority', 2)
            findings = parse_review(text)
            verdict = {'approved': not any(p <= block for p, _ in findings), 'summary': text.strip(),
                       'findings': [f'[P{p}] {b}' for p, b in findings if p <= block],
                       'non_blocking': [f'[P{p}] {b}' for p, b in findings if p > block]}
            save(root / f'review-{n}.result.json', verdict)
            evidence = json.loads((root / f'checks-{n}.json').read_text())
            passed = all(x['exit_code'] == 0 for x in evidence if x['required'])
            if verdict['approved'] and not verdict['findings'] and passed:
                advance('complete')
            elif n >= state['config']['max_fix_rounds']:
                advance('needs-attention')
            else:
                advance('fix')
    print(f"Status: {state['stage']}\nCheckout: {state['checkout']}\nEvidence: {root}")
    return 0 if state['stage'] == 'complete' else 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('task', nargs='?')
    parser.add_argument('--repo', default=str(HERE.parent))
    parser.add_argument('--config', default=str(HERE / 'config.json'))
    parser.add_argument('--doctor', action='store_true')
    parser.add_argument('--bug', action='store_true',
                        help='Bug mode: Codex reproduces and diagnoses the cause before Claude plans')
    parser.add_argument('--resume', type=Path, help='Run folder printed by an earlier run')
    parser.add_argument('--branch', help='Create and switch to this branch first (default: stay on the current branch)')
    parser.add_argument('--base', help='Branch or commit to start a new branch from (default: current HEAD)')
    parser.add_argument('--spec', type=Path, help='Design spec file every agent must follow')
    args = parser.parse_args()
    if args.doctor:
        doctor()
        return 0
    if not args.resume and not args.task:
        parser.error('Provide a task description, --resume RUN_FOLDER, or --doctor')
    doctor()
    if args.resume:
        root = args.resume.resolve()
    else:
        repo = Path(capture(['git', 'rev-parse', '--show-toplevel'], args.repo)).resolve()
        dirty = capture(['git', 'status', '--porcelain'], repo)
        config = json.loads(Path(args.config).read_text())
        if not 0 <= config['max_fix_rounds'] <= 2:
            raise Stop('max_fix_rounds must be between 0 and 2')
        if not config.get('checks') or not any(c.get('required', True) for c in config['checks']):
            raise Stop('Configure at least one required check')
        tag = datetime.datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:6]
        root = repo.parent / (repo.name + '-ai-runs') / tag
        # Without --branch or --base the run stays on the current branch.
        new_branch = bool(args.branch or args.base)
        branch = (args.branch or 'ai/' + tag) if new_branch else capture(['git', 'branch', '--show-current'], repo)
        if new_branch and dirty:
            raise Stop('Source has uncommitted changes, and --branch/--base switch branches; commit or stash them first.')
        if new_branch:
            try:
                capture(['git', 'check-ref-format', '--branch', branch], repo)
            except Stop:
                raise Stop(f'Invalid branch name: {branch}')
            if subprocess.run(['git', 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch],
                              cwd=repo, stdout=subprocess.DEVNULL).returncode == 0:
                raise Stop(f'Branch {branch} already exists. Choose another name.')
        try:
            head = capture(['git', 'rev-parse', '--verify', (args.base or 'HEAD') + '^{commit}'], repo)
        except Stop:
            raise Stop(f'Unknown base: {args.base}')
        # Uncommitted work becomes the starting point: diffs and reviews then show only the run's changes.
        base = worktree_tree(repo) if dirty else head
        if args.spec and not args.spec.is_file():
            raise Stop(f'Spec file not found: {args.spec}')
        validate_skills(config)
        root.mkdir(parents=True)
        checkout = repo
        if new_branch:
            capture(['git', 'switch', '-c', branch, base], repo)
        state = {'run': str(root), 'repo': str(repo), 'checkout': str(checkout),
                 'base': base, 'head': head, 'branch': branch, 'task': args.task, 'config': config,
                 'mode': 'bug' if args.bug else 'feature', 'round': 0, 'stage': 'setup',
                 'spec': bool(args.spec)}
        if args.spec:
            shutil.copyfile(args.spec, root / 'spec.md')
        copy_skills(config, root)
        save(root / 'state.json', state)
        print(f'Run folder: {root}', flush=True)
        print(f'Working in place on branch {branch or "(detached HEAD)"} at {head[:7]}.', flush=True)
        if dirty:
            print('Your uncommitted changes are the starting point; the review covers only what the run changes.', flush=True)
    with (root / 'run.lock').open('w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Stop('This run is already active')
        return run(json.loads((root / 'state.json').read_text()))


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (Stop, OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f'STOPPED: {exc}', file=sys.stderr)
        sys.exit(2)
