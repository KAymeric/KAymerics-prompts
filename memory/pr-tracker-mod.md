---
name: pr-tracker-mod
description: "Where the user's pr-tracker Claude Code mod (PR/ticket side pane) lives, how to update it, and the status rules they chose"
metadata:
  node_type: memory
  type: project
  originSessionId: dccca80e-bbc2-4344-aab4-b68fbd24db91
  modified: 2026-12-04T14:43:21.400Z
---

The user's "pr-tracker" mod (side pane "Mes PRs": one card per YouTrack ticket, sections À corriger / En cours / Validées / Brouillons) is installed at user scope since 2026-12-04 from the local marketplace `local-mods` at `/home/aymeric/.claude/local-mods/pr-tracker/`, like [[usage-blueprint-mod]]. Its README lists the behaviour.

**Why:** the user wants to follow all their Cospirit PRs and tickets live while working in Claude.

**How to apply:** edit `~/.claude/local-mods/pr-tracker/`, bump `version` in its plugin.json, then `claude plugin marketplace update local-mods` and `claude plugin update pr-tracker@local-mods`; `claude plugin validate` and `claude plugin test` on the folder. It is also published to the Cospirit org library (claude.ai, plugin_01U73wwg8xmGYWVaFgcfETio), and the desktop app loads that remote copy over the local one ("exists in both remote and local. Using remote." in ~/.config/Claude/logs/main.log): after each change, republish with PublishPlugin (replace, after the user's yes), or the desktop keeps the old version. Status rules the user settled on (non-obvious):
- a change request stands until that same reviewer approves (→ can be Validées) or is re-requested as reviewer (→ En cours); another reviewer's approval does not clear it;
- comment-only reviews and unresolved threads only count if newer than the last approval;
- green = 2+ approvals incl. a senior (jbdz, Jagagon, lotholf);
- a ticket whose PRs all have those approvals but are held back (re-requested reviewer's change request/comment, open thread) goes to Validées once the PR reached preprod after the latest blocking review: a preprod merge of its branch, or a copy of one of its commits, made since (the user means "put in preprod after the comment", not "commit written after");
- several open conversations share one board file `~/.cache/pr-tracker/board.json`; only the session that claims the refresh there fetches and sends the push notification (the user asked for one fetch/notification, all panes in sync);
- blue (Validées) = a PR commit missing from preprod (latest release/* for lc-spirit), matched by message + author date because hashes differ after rebase/cherry-pick.
