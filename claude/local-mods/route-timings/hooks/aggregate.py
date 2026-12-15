"""Aggregate a Traefik JSON access log per route: argv = log path, search text."""
import json
import re
import sys

UUID = re.compile(r"/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=/|$)", re.I)
NUMBER = re.compile(r"/\d+(?=/|$)")
ASSET = re.compile(r"(\.(js|mjs|ts|vue|css|map|png|jpe?g|svg|gif|ico|woff2?|ttf)$)|^/(@|node_modules/|src/)")


def route_of(path):
    path = path.split("?", 1)[0]
    return NUMBER.sub("/{id}", UUID.sub("/{uuid}", path)) or "/"


def main():
    log_path, search = sys.argv[1], sys.argv[2].strip().lower()
    groups = {}
    with open(log_path, encoding="utf-8", errors="replace") as log:
        for line in log:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            method = entry.get("RequestMethod", "")
            path = entry.get("RequestPath", "")
            if method == "OPTIONS" or ASSET.search(path.split("?", 1)[0]):
                continue
            host = entry.get("RequestHost", "")
            route = route_of(path)
            if search and search not in f"{method} {host}{route}".lower():
                continue
            key = (method, host, route)
            group = groups.setdefault(key, {"durations": [], "errors": 0, "last": ""})
            group["durations"].append(entry.get("Duration", 0) / 1e6)
            if entry.get("DownstreamStatus", 0) >= 500:
                group["errors"] += 1
            group["last"] = max(group["last"], entry.get("StartUTC", ""))

    results = []
    for (method, host, route), group in groups.items():
        durations = sorted(group["durations"])
        count = len(durations)
        results.append({
            "method": method,
            "host": host,
            "route": route,
            "count": count,
            "avgMs": round(sum(durations) / count, 1),
            "p10Ms": round(durations[int(count * 0.10)], 1),
            "p95Ms": round(durations[min(count - 1, int(count * 0.95))], 1),
            "maxMs": round(durations[-1], 1),
            "errors": group["errors"],
            "last": group["last"],
        })
    results.sort(key=lambda one: one["count"], reverse=True)
    print(json.dumps(results[:100]))


main()
