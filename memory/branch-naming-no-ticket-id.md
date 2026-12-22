---
name: branch-naming-no-ticket-id
description: Never put the YouTrack ticket number in a git branch name
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c516123-06c8-41e1-ae30-d8ef610b1f3d
  modified: 2026-12-22T08:21:26.049Z
---

Never include the ticket number (e.g. ptf-1947) in a branch name. Name branches after the feature only, with the repo's usual prefix: `feature/hide-socle-campaign`.

**Why:** the user explicitly corrected this (2026-12-22, ticket PTF-1947) and asked that it never happen again.

**How to apply:** when creating a branch for a ticket, derive a short kebab-case name from what the change does, keep the repo's prefix (`feature/`), no ticket id.
