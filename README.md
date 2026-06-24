# sdlc

SDK-driven SDLC runner that orchestrates plan → build → review → validate → issue → PR against any target repository.

The workflow is fixed; sub-agents, skills, and rules come from the **target repo**. Override sub-agents by adding `.cursor/agents/{plan,build,review,validate,fix}.md` in the target repo. Missing definitions fall back to bundled defaults in `src/subagents/defaults/`.

## Pipeline

1. **Plan** — local Opus agent with the `plan` sub-agent reads the next item from `agent-work/ready/` and returns a JSON parallel task plan.
2. **Build** — one cloud agent per task (respecting `dependsOn` waves) using the `build` sub-agent; each produces a structured `/handoff`.
3. **Review** — cloud `review` sub-agent runs `/review-bugbot` and returns JSON issues plus an updated work summary.
4. **Review fixes** — one cloud `fix` agent per review issue.
5. **Validate** — cloud `validate` sub-agent checks the plan via browser UI / tests and returns JSON issues.
6. **Validation fixes** — one cloud `fix` agent per validation issue.
7. **Issue** — creates a tracking GitHub issue via `gh`, honoring the target repo's `.cursor/commands/_issue-creation.md` when present (exactly one `cap:` label).
8. **PR** — opens a pull request via `gh pr create` with a Conventional Commits title and `Closes #NN` in the body, linked to the tracking issue.

When SDLC starts, the ready file is moved to `agent-work/working/` with metadata added. When SDLC finishes, it moves to `agent-work/complete/` with completion metadata.

## Setup

```bash
pnpm install
export CURSOR_API_KEY="cursor_..."
```

Local environment files, package-manager config, and provider credentials are ignored by default; commit only sanitized examples such as `.env.example`.

Target repo requirements:

- Git `origin` remote (for cloud clone URL)
- `agent-work/ready/` — drop markdown work items here (no metadata required)
- Optional `.cursor/agents/*.md` sub-agent overrides
- Optional `.cursor/commands/_issue-creation.md` for ASC 350-40 / cap label rules
- Optional `.cursor/commands/commit-push.md` for PR title/body conventions

## agent-work format

Drop a plain markdown file in `agent-work/ready/`. No frontmatter required.

**Minimum example — `agent-work/ready/fix-retention.md`:**

```markdown
# Scope donor retention by tenant

Implement plans/001-scope-donor-retention-by-tenant.md.
```

The runner infers `id` and `title` from the filename and heading, then on pickup writes metadata and moves the file:

```
agent-work/
  ready/       ← you drop files here
  working/     ← runner moves here when SDLC starts
  complete/    ← runner moves here when SDLC finishes
```

**After pickup (`agent-work/working/fix-retention.md`):**

```markdown
---
id: fix-retention
status: working
title: Scope donor retention by tenant
capLabel: cap: maintenance
prType: chore
startedAt: 2026-06-23T12:00:00.000Z
---

# Scope donor retention by tenant
...
```

**After completion (`agent-work/complete/fix-retention.md`):** same fields plus `completedAt`, `issueUrl`, `issueNumber`, `prUrl`, `deliverableBranch`, `verification`.

Defaults when not specified: `capLabel: cap: maintenance`, `prType: chore`. Override by adding frontmatter to the ready file before SDLC runs, or edit the working file if you need to abort and re-queue.

Files are picked in sorted filename order from `ready/`.

## Run

From the **target repo directory**:

```bash
# One-time: link the sdlc command globally
cd ~/git/sdlc && pnpm link --global

# Then from any repo (e.g. mission-graph)
cd ~/git/mission-graph
sdlc                  # uses current directory as target
sdlc --dry-run
sdlc --skip-pr
```

Without a global link, use a shell function (add to `~/.zshrc`):

```bash
sdlc() {
  SDLC_REPO="$(pwd)" pnpm --dir "$HOME/git/sdlc" sdlc "$@"
}
```

Or pass `--repo` explicitly:

```bash
pnpm --dir ~/git/sdlc sdlc --repo "$(pwd)" --dry-run
```

### From sdlc itself (dev)

```bash
pnpm sdlc --repo ../mission-graph --dry-run
```

Output is JSON on stdout with task statuses, validation verdict, issue URL, and PR URL.

### Options

```bash
sdlc --dry-run
sdlc --skip-issue    # skips issue + PR
sdlc --skip-pr       # skip PR only
sdlc --plan-model claude-opus-4-8 --build-model composer-2.5
```

## Target repo sub-agents

| File | Role |
|------|------|
| `.cursor/agents/plan.md` | Decompose ready work into parallel tasks |
| `.cursor/agents/build.md` | Implement one scoped task + handoff |
| `.cursor/agents/review.md` | Bugbot review + issue JSON |
| `.cursor/agents/validate.md` | Plan validation + issue JSON |
| `.cursor/agents/fix.md` | Single-issue fix |

Cloud agents automatically load project rules, skills, and MCP from the cloned target repo.
