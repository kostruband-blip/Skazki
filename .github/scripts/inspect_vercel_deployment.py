#!/usr/bin/env python3
"""Read-only report of the specified Vercel deployment metadata."""
import datetime as dt
import json
import os
import sys

from vercel_catalog import Vercel, known_projects, log

DEPLOYMENT_ID = "dpl_3mpJ3s7JYNHGEJM6YxuUn57mEDCH"
FIELDS = ("readyState", "source", "target", "createdAt", "buildingAt", "ready", "projectSettings")


def epoch_seconds(value):
    if isinstance(value, (int, float)):
        return float(value) / 1000 if abs(value) >= 100_000_000_000 else float(value)
    if isinstance(value, str):
        try:
            parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            return parsed.timestamp()
        except ValueError:
            return None
    return None


def main():
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    if not token:
        raise SystemExit("VERCEL_TOKEN is missing; cannot inspect the deployment.")

    v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    v.resolve_scope(known_projects())
    deployment = v.get_deployment(DEPLOYMENT_ID)
    start = epoch_seconds(deployment.get("buildingAt"))
    end = epoch_seconds(deployment.get("ready"))
    duration = round(end - start, 3) if start is not None and end is not None else None
    report = {
        "id": deployment.get("id") or deployment.get("uid"),
        "fields": {field: deployment.get(field) for field in FIELDS},
        "fieldPresent": {field: field in deployment for field in FIELDS},
        "buildDurationSeconds": duration,
    }
    log("::notice::DEPLOYMENT_METADATA " + json.dumps(report, ensure_ascii=False, sort_keys=True,
                                                       separators=(",", ":")))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit as exc:
        if isinstance(exc.code, str):
            log("::error::%s" % exc.code)
            sys.exit(1)
        raise
