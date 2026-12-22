---
name: lint-before-push-amend-fixes
description: Always run the project linters on all changed files before any push; lint fixes are amended into the last commit
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c516123-06c8-41e1-ae30-d8ef610b1f3d
  modified: 2026-12-22T14:38:22.836Z
---

Before every push (and before creating a PR), run the repo's linters on every file the branch changes, inside the container: php-cs-fixer (dry-run, one file per call) for cospirit-api, eslint / type-check for back-office, `npm run lint` equivalent for cockpit. Fix what they report before pushing.

When fixing lint (or review) issues on work already committed, `git commit --amend` the last commit instead of adding a new one (then force-push with lease if it was already pushed).

**Why:** the user caught me pushing PTF-1947 PRs without running the linters (php-cs-fixer found Yoda conditions), and asked (2026-12-22) to always lint before push and to amend rather than add fix commits.

**How to apply:** make linting a step of every push/PR plan; related: [[branch-naming-no-ticket-id]].
