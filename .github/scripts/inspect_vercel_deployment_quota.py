#!/usr/bin/env python3
"""Read-only count of all Vercel deployments in the resolved account scope over 24 hours."""
import datetime as dt
import json
import os
import sys
import time

from vercel_catalog import Vercel, known_projects, log

WINDOW_MS = 24 * 60 * 60 * 1000
DAILY_LIMIT = 100
PLANNED_DEPLOYMENTS = 1
MIN_REMAINING_AFTER_DEPLOY = 5
PAGE_SIZE = 100
MAX_PAGES = 20


def timestamp_ms(value):
    if isinstance(value, (int, float)):
        return int(value * 1000 if abs(value) < 100_000_000_000 else value)
    if isinstance(value, str):
        try:
            number = float(value)
            return int(number * 1000 if abs(number) < 100_000_000_000 else number)
        except ValueError:
            try:
                parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
                if parsed.tzinfo is None:
                    parsed = parsed.replace(tzinfo=dt.timezone.utc)
                return int(parsed.timestamp() * 1000)
            except ValueError:
                return None
    return None


def deployment_created_ms(deployment):
    for key in ("createdAt", "created"):
        value = timestamp_ms(deployment.get(key))
        if value is not None:
            return value
    return None


def count_recent_deployments(vercel, now_ms=None):
    now_ms = int(now_ms if now_ms is not None else time.time() * 1000)
    since_ms = now_ms - WINDOW_MS
    until_ms = now_ms
    deployments_by_id = {}
    missing_timestamps = 0
    pages = 0
    complete = False
    seen_cursors = set()

    while pages < MAX_PAGES:
        response = vercel.call(
            "GET",
            "/v6/deployments",
            limit=str(PAGE_SIZE),
            since=str(since_ms),
            until=str(until_ms),
        )
        if not isinstance(response, dict) or not isinstance(response.get("deployments"), list):
            raise ValueError("Unexpected Vercel /v6/deployments response; expected a deployments array.")

        page = response["deployments"]
        pages += 1
        for deployment in page:
            if not isinstance(deployment, dict):
                continue
            created_ms = deployment_created_ms(deployment)
            if created_ms is None:
                missing_timestamps += 1
                continue
            if not since_ms <= created_ms <= now_ms:
                continue
            deployment_id = deployment.get("uid") or deployment.get("id")
            if deployment_id is None:
                deployment_id = json.dumps(deployment, sort_keys=True, ensure_ascii=False)
            deployments_by_id[str(deployment_id)] = deployment

        pagination = response.get("pagination") or {}
        cursor = pagination.get("next") if isinstance(pagination, dict) else None
        if cursor in (None, "", 0, "0"):
            complete = len(page) < PAGE_SIZE
            break
        cursor_ms = timestamp_ms(cursor)
        if cursor_ms is None:
            break
        if cursor_ms <= since_ms:
            complete = True
            break
        if cursor_ms >= until_ms or cursor_ms in seen_cursors:
            break
        seen_cursors.add(cursor_ms)
        until_ms = cursor_ms
    else:
        complete = False

    return {
        "windowStart": dt.datetime.fromtimestamp(since_ms / 1000, dt.timezone.utc).isoformat(),
        "windowEnd": dt.datetime.fromtimestamp(now_ms / 1000, dt.timezone.utc).isoformat(),
        "count": len(deployments_by_id),
        "missingTimestamps": missing_timestamps,
        "pagesRead": pages,
        "complete": complete,
        "scopeTeamId": vercel.team_id or None,
    }


def main():
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    if not token:
        raise SystemExit("VERCEL_TOKEN is missing; cannot inspect deployment quota.")

    vercel = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    known = sorted(set(known_projects()) | {"wonderpath-quest"})
    if not known:
        raise SystemExit("No known Vercel projects are available to resolve the account scope.")
    vercel.resolve_scope(known)
    missing = [name for name in known if not vercel.get_project(name)]
    if missing:
        raise SystemExit("Could not verify one account scope for all known projects (%s); quota count would be incomplete."
                         % ", ".join(missing))
    result = count_recent_deployments(vercel)
    result.update({
        "dailyLimit": DAILY_LIMIT,
        "plannedDeployments": PLANNED_DEPLOYMENTS,
        "minimumRemainingAfterDeploy": MIN_REMAINING_AFTER_DEPLOY,
    })
    remaining_after_one = DAILY_LIMIT - result["count"] - PLANNED_DEPLOYMENTS
    result["remainingAfterOne"] = remaining_after_one
    result["safeToDeployOne"] = (
        result["complete"]
        and result["missingTimestamps"] == 0
        and remaining_after_one >= MIN_REMAINING_AFTER_DEPLOY
    )
    log("::notice::VERCEL_DEPLOYMENT_QUOTA " + json.dumps(
        result, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    if not result["safeToDeployOne"]:
        log("::warning::Quota check is not conclusive or leaves fewer than %d deployments after one new deployment; "
            "do not deploy." % MIN_REMAINING_AFTER_DEPLOY)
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
        log("::error::Deployment quota inspection failed: %s: %s" % (type(exc).__name__, exc))
        sys.exit(1)
