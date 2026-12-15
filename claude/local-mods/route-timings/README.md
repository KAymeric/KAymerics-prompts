# route-timings

Side pane "Temps des routes": search a route and see its response times, computed from the JSON access log of the local Traefik (`dev-stack` reverse proxy).

- `/route-timings [search]` opens the pane; the argument runs the search at once (without one, the last search is run again).
- Type part of a method, host or path and press Enter; an empty search lists every route (the 100 most called).
- Per route: average (green, orange from 300 ms, red from 1 s), p10, p95, max, number of calls and 5xx errors.
- Requests are grouped by method + host + route: UUIDs become `{uuid}`, numeric ids `{id}`, the query string is ignored. Vite dev-server assets and `OPTIONS` requests are left out.
- **Rafraîchir** reads the log again; **Vider le log** empties it at once (no confirmation), to measure from a clean slate.

The log is aggregated by `hooks/aggregate.py` (run with `python3 -I`), which reads the whole file on each search.

## Requirements

- `python3` on the host.
- `docker`, to empty the log (`docker exec reverse-proxy truncate -s 0 /logs/access.log`: the file belongs to root).
- **Traefik access logs enabled**, written to `~/PhpstormProjects/dev-stack/docker/reverse-proxy/logs/access.log` (path set in `ACCESS_LOG`, `hooks/register.tsx`). They are off by default in `dev-stack`; see below.

## Enabling the Traefik access logs locally

Done with a local Compose override, so the shared `dev-stack/docker/docker-compose.yaml` is untouched and nothing shows in `git status`.

1. Create `dev-stack/docker/docker-compose.override.yaml` (Compose loads it automatically next to `docker-compose.yaml`). `command` replaces the whole list, so it repeats the original flags and adds the four `--accesslog` ones; if the original list changes upstream, update this copy too.

   ```yaml
   # Local only (excluded in .git/info/exclude): Traefik access logs for the route-timings mod
   services:
     reverse-proxy:
       command:
         - "--api.insecure=false"
         - "--api.dashboard=true"
         - "--entrypoints.web.address=:80"
         - "--entrypoints.secure.address=:443"
         - "--entrypoints.web.http.redirections.entryPoint.to=secure"
         - "--entrypoints.web.http.redirections.entryPoint.scheme=https"
         - "--providers.docker=true"
         - "--providers.docker.exposedbydefault=false"
         - "--providers.file.filename=/etc/traefik/dynamic_conf/conf.yml"
         - "--log.level=DEBUG"
         - "--accesslog=true"
         - "--accesslog.format=json"
         - "--accesslog.filepath=/logs/access.log"
         - "--accesslog.fields.headers.defaultmode=drop"
       volumes:
         - ./reverse-proxy/logs:/logs
   ```

   `fields.headers.defaultmode=drop` keeps request headers (and so `Authorization` tokens) out of the log.

2. Keep it out of git, locally only (not in the shared `.gitignore`):

   ```bash
   cd ~/PhpstormProjects/dev-stack
   mkdir -p docker/reverse-proxy/logs
   printf 'docker/docker-compose.override.yaml\ndocker/reverse-proxy/logs/\n' >> .git/info/exclude
   ```

3. Recreate the proxy (every `*.cospirit.local` site is down for a few seconds):

   ```bash
   cd ~/PhpstormProjects/dev-stack/docker && docker compose up -d reverse-proxy
   ```

4. Check: browse any local site, then `tail -1 ~/PhpstormProjects/dev-stack/docker/reverse-proxy/logs/access.log` shows a JSON line with `Duration` (nanoseconds), `RequestMethod`, `RequestHost` and `RequestPath`.

Traefik never rotates this file: empty it from the pane (**Vider le log**) when it gets big. To turn the logs off, delete the override file and run step 3 again.
