#!/usr/bin/env python3
"""Read-only report of the existing WonderPath deployment's source file tree."""
import json
import os
import sys

from vercel_catalog import Vercel, known_projects, log

DEPLOYMENT_ID = "dpl_3mpJ3s7JYNHGEJM6YxuUn57mEDCH"


def normalize_path(path):
    return "/".join(part for part in str(path).replace("\\", "/").split("/") if part and part != ".")


def flatten_tree(entries, prefix=""):
    """Return (path, type) pairs from Vercel's nested FileTree response."""
    flattened = []
    for entry in entries if isinstance(entries, list) else []:
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str):
            continue
        name = normalize_path(entry["name"])
        path = normalize_path("/".join(part for part in (prefix, name) if part))
        kind = entry.get("type", "unknown")
        if path:
            flattened.append((path, kind))
        flattened.extend(flatten_tree(entry.get("children", []), path))
    return flattened


def main():
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    if not token:
        raise SystemExit("VERCEL_TOKEN is missing; cannot inspect deployment files.")

    v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    try:
        v.resolve_scope(known_projects())
        tree = v.call("GET", "/v6/deployments/%s/files" % DEPLOYMENT_ID)
    except Exception as exc:
        detail = json.dumps({"errorType": type(exc).__name__, "error": str(exc)}, ensure_ascii=False,
                            separators=(",", ":"))
        log("::error::DEPLOYMENT_FILE_TREE_READ_FAILED " + detail)
        return 1
    if not isinstance(tree, list):
        detail = json.dumps({"error": "expected a JSON array", "responseType": type(tree).__name__},
                            separators=(",", ":"))
        log("::error::DEPLOYMENT_FILE_TREE_UNEXPECTED_RESPONSE " + detail)
        return 1

    flattened = flatten_tree(tree)
    by_path = {path: kind for path, kind in flattened}
    top_level = [
        {"name": entry.get("name"), "type": entry.get("type")}
        for entry in tree
        if isinstance(entry, dict)
    ]

    wonderpath_children = [
        {"name": path[len("wonderpath/"):], "type": kind}
        for path, kind in flattened
        if path.startswith("wonderpath/") and "/" not in path[len("wonderpath/"):]
    ]
    has_app = any(path == "wonderpath/app" or path.startswith("wonderpath/app/") for path in by_path)
    has_pages = any(path == "wonderpath/pages" or path.startswith("wonderpath/pages/") for path in by_path)
    checks = {
        "wonderpathDirectory": "wonderpath" in by_path and by_path["wonderpath"] == "directory",
        "wonderpath/package.json": by_path.get("wonderpath/package.json") == "file",
        "wonderpath/package-lock.json": by_path.get("wonderpath/package-lock.json") == "file",
        "wonderpath/next.config.*": any(
            path.startswith("wonderpath/next.config.") and "/" not in path[len("wonderpath/"):]
            and kind == "file"
            for path, kind in flattened
        ),
        "wonderpath/app/ or wonderpath/pages/": has_app or has_pages,
        "wonderpath/app/": has_app,
        "wonderpath/pages/": has_pages,
    }
    report = {
        "deploymentId": DEPLOYMENT_ID,
        "topLevel": top_level,
        "wonderpathChildren": wonderpath_children,
        "checks": checks,
        "entryCount": len(flattened),
    }
    log("::notice::DEPLOYMENT_FILE_TREE " + json.dumps(report, ensure_ascii=False, sort_keys=True,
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
