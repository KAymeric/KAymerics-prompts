# pr-tracker

Side pane listing my open Cospirit PRs (`author:@me org:cospirit`), one card per YouTrack ticket, refreshed every 5 minutes (↻ to force it).

- Sections: À corriger (red, unfolded), En cours (orange), Validées (green), Brouillons (grey).
- Card: status dot, ticket id linked to YouTrack (branch name for a PR without ticket), ticket title once the pane is wider than a third of the window, one PR icon per PR (short repo name above when several).
- Red: a change request still standing (reviewer neither approved since nor re-requested), a comment-only review since the last approval, or the `Recette KO` tag. Tickets assigned to me and tagged Recette KO show even when their PRs are merged (or with no PR at all). PR icon red (changes) or orange (comments); a Recette KO ticket gets a pink dot.
- Green: 2+ approvals including a senior (jbdz, Jagagon, lotholf), no open thread newer than the last approval.
- Blue (in Validées): a PR has commits missing from `preprod` (latest `release/*` for lc-spirit), matched by message + author date, not hash.
- Push notification (Remote Control) when a new ticket lands in À corriger.
- Several conversations open at once share one board in `~/.cache/pr-tracker/board.json`: the one that claims a refresh there fetches and notifies, the others re-read the file every 20 s.

Needs `gh` logged in and the YouTrack token in `~/.config/youtrack/token` (read inline by the shell, never by the module). `/prs` reopens the pane.
