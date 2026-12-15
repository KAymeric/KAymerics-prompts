---
name: route-timings-mod
description: "Where the user's route-timings mod (route response-time pane from Traefik logs) lives, and the local Traefik override it relies on"
metadata:
  node_type: memory
  type: project
  originSessionId: cc3e17aa-fd09-4b3c-9417-ce0610ccfa27
  modified: 2026-12-15T09:27:08.814Z
---

The user's "route-timings" mod (pane "Temps des routes", `/route-timings [search]`: avg/p10/p95/max per route, "Vider le log" button with no confirmation, as the user asked) is installed at user scope since 2026-12-15 from the local marketplace `local-mods` at `/home/aymeric/.claude/local-mods/route-timings/`, like [[pr-tracker-mod]] and [[usage-blueprint-mod]].

It reads `~/PhpstormProjects/dev-stack/docker/reverse-proxy/logs/access.log`, written by Traefik only thanks to a local, git-excluded `dev-stack/docker/docker-compose.override.yaml` (accesslog JSON flags + `./reverse-proxy/logs:/logs` volume). Its README explains the setup.

**Why:** the user wants response-time stats on their dev routes without touching the shared dev-stack compose.

**How to apply:** edit `~/.claude/local-mods/route-timings/`, bump `version`, then `claude plugin marketplace update local-mods` and `claude plugin update route-timings@local-mods`. If dev-stack's `reverse-proxy` command list changes upstream, the override's copy of it must be updated too (Compose replaces `command` wholesale).
