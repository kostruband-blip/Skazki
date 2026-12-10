#!/usr/bin/env python3
"""Read-only report of the WonderPath Vercel project settings requested for diagnosis."""
import json
import os
import sys

from vercel_catalog import Vercel, known_projects, log


def main():
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    if not token:
        raise SystemExit("VERCEL_TOKEN is missing; cannot inspect Vercel projects.")

    v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    v.resolve_scope(known_projects())

    fields = (
        "framework",
        "buildCommand",
        "outputDirectory",
        "rootDirectory",
        "installCommand",
        "nodeVersion",
        "ssoProtection",
    )
    projects = (
        ("wonderpath-quest", "prj_dxdACrcxpTSmCB8tcIudeOE3Gg9D"),
        ("wonderpath", "wonderpath"),
    )
    for expected_name, identifier in projects:
        project = v.get_project(identifier)
        if not project:
            raise SystemExit("Vercel project %s (%s) was not found in the selected scope." %
                             (expected_name, identifier))
        report = {
            "expectedName": expected_name,
            "id": project.get("id"),
            "name": project.get("name"),
            "fields": {field: project.get(field) for field in fields},
            "fieldPresent": {field: field in project for field in fields},
        }
        log("::notice::PROJECT_SETTINGS " + json.dumps(report, ensure_ascii=False, sort_keys=True,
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
