#!/usr/bin/env python3
"""Check the generated Next.js landing HTML for working Yandex Metrika loaders.

Run from the repository root after building both apps:
  (cd wonderpath && npm run build)
  (cd questkids && npm run build)
  python .github/scripts/test_metrika_build.py
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APPS = ("wonderpath", "questkids")
REQUIRED_MARKERS = (
    "https://mc.yandex.ru/metrika/tag.js",
    "k.src=r",
)


def main():
    for app in APPS:
        html_path = ROOT / app / ".next" / "server" / "app" / "index.html"
        if not html_path.is_file():
            raise SystemExit("Build HTML not found for %s: %s" % (app, html_path))
        html = html_path.read_text(encoding="utf-8")
        missing = [marker for marker in REQUIRED_MARKERS if marker not in html]
        if missing:
            raise SystemExit("%s build HTML is missing Metrika marker(s): %s" % (app, ", ".join(missing)))
        print("%s: built HTML contains both required Metrika markers" % app)


if __name__ == "__main__":
    main()
