# pr-tracker

Side pane listing my open Cospirit PRs (`author:@me org:cospirit`), one card per YouTrack ticket, refreshed every 5 minutes (↻ to force it).

![The Mes PRs pane](https://raw.githubusercontent.com/KAymeric/KAymerics-prompts/main/claude/local-mods/pr-tracker/assets/screenshot.png)

- Sections: À corriger (red, unfolded), En cours (orange), Validées (green), Brouillons (grey).
- Card: status dot, ticket id linked to YouTrack (its current id when the ticket moved to another project; branch name for a PR without ticket), ticket title once the pane is wider than a third of the window, one PR icon per PR with the short repo name above it.
- Red: a change request still standing (reviewer neither approved since nor re-requested), a comment-only review since the last approval, or the `Recette KO` tag. Tickets assigned to me and tagged Recette KO show even when their PRs are merged (or with no PR at all). PR icon red (changes) or orange (comments); a Recette KO ticket gets a pink dot.
- Green: 2+ approvals including a senior (jbdz, Jagagon, lotholf), no open thread newer than the last approval.
- A ticket whose PRs all have their approvals but are held back (re-requested reviewer, comment or open thread) is validated once the PR reached preprod after that review (its branch merged into preprod, or one of its commits copied there).
- En cours: PR icon orange while the PR lacks those 2 approvals with a senior, green once it has them (whatever else it waits on).
- Blue (in Validées): a PR has commits missing from `preprod` (latest `release/*` for lc-spirit), matched by message + author date, not hash.
- Push notification (Remote Control) when a new ticket lands in À corriger.
- Several conversations open at once share one board in `~/.cache/pr-tracker/board.json`: the one that claims a refresh there fetches and notifies, the others re-read the file every 20 s.

`/prs` reopens the pane.

## Requirements

- **GitHub CLI** (`gh`) installed and logged in (`gh auth login`) with access to the `cospirit` organization.
- **A YouTrack API token** in `~/.config/youtrack/token` (YouTrack → Profile → Account Security → New token). It is read inline by the shell for each call, never by the module, and never written anywhere else. Without it the pane still lists the PRs, but shows no ticket titles and no Recette KO tickets.
  The [`cospirit-youtrack` skill](https://github.com/KAymeric/KAymerics-prompts/tree/main/claude/skills/cospirit-youtrack) is recommended: it uses the same token file and lets Claude read tickets and move them between columns.
