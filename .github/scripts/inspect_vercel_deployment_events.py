#!/usr/bin/env python3
"""Print the last 40 events for a failed deployment, using GET only."""
import datetime as dt
import json
import os
import sys

from vercel_catalog import Vercel, known_projects, log


def timestamp_ms(value):
    if isinstance(value, (int, float)):
        return int(value * 1000 if abs(value) < 100_000_000_000 else value)
    if isinstance(value, str):
        try:
            parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            return int(parsed.timestamp() * 1000)
        except ValueError:
            return None
    return None


def event_time(event):
    for key in ("createdAt", "created", "date"):
        value = timestamp_ms(event.get(key))
        if value is not None:
            return value
    return None


def main():
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    deployment_id = os.environ.get("DEPLOYMENT_ID", "").strip()
    if not token:
        raise SystemExit("VERCEL_TOKEN is missing; cannot inspect deployment events.")
    if not deployment_id:
        raise SystemExit("DEPLOYMENT_ID is missing; cannot inspect deployment events.")

    vercel = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    vercel.resolve_scope(known_projects())
    response = vercel.call("GET", "/v3/deployments/%s/events" % deployment_id)
    if isinstance(response, list):
        events = response
    elif isinstance(response, dict) and isinstance(response.get("events"), list):
        events = response["events"]
    else:
        raise SystemExit("Unexpected Vercel events response; expected an event array.")

    indexed = [(event_time(event), index, event) for index, event in enumerate(events) if isinstance(event, dict)]
    if any(item[0] is not None for item in indexed):
        indexed.sort(key=lambda item: (item[0] is None, item[0] or 0, item[1]))
    last_events = [item[2] for item in indexed[-40:]]
    log("::notice::DEPLOYMENT_EVENTS id=%s totalReturned=%d showing=%d" %
        (deployment_id, len(events), len(last_events)))
    for index, event in enumerate(last_events, 1):
        log("::notice::DEPLOYMENT_EVENT %02d %s" % (
            index, json.dumps(event, ensure_ascii=False, sort_keys=True, separators=(",", ":"))))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit as exc:
        if isinstance(exc.code, str):
            log("::error::%s" % exc.code)
            sys.exit(1)
        raise
    except Exception as exc:
        log("::error::Deployment events inspection failed: %s: %s" % (type(exc).__name__, exc))
        sys.exit(1)
