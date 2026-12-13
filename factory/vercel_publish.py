#!/usr/bin/env python3
"""Публикация одобренного приложения из apps/<slug> (по образцу .github/scripts/vercel_catalog.py).

Фазы:
  prepare — создаёт счётчик Яндекс.Метрики (если пусто) и пишет site_url/metrika_id в site.json;
  deploy  — создаёт/берёт проект Vercel, деплоит production с projectSettings, ставит алиас,
            проверяет БЕЗ следования редиректам: HTTP 200, нет x-vercel-error,
            в сыром HTML есть mc.yandex.ru/metrika/tag.js и k.src=r.
Любая ошибка -> exit 1, БЕЗ повторных попыток.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "scripts"))
import vercel_catalog as vc  # noqa: E402


def log(msg):
    print(msg, flush=True)


def die(msg):
    log("::error::" + msg)
    sys.exit(1)


def site_path(slug):
    return os.path.join(vc.ROOT, "apps", slug, "site.json")


def load_cfg(slug):
    path = site_path(slug)
    if not os.path.isfile(path):
        die("нет apps/%s/site.json" % slug)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save_cfg(slug, cfg):
    with open(site_path(slug), "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
        f.write("\n")


def require_env(name, phase):
    value = os.environ.get(name, "").strip()
    if not value:
        die("%s: не задан %s (Settings -> Secrets)" % (phase, name))
    return value


def candidate_names(cfg):
    """Имена для адреса: все из vercel_names + новые, если все заняты (пример: safekids-pravila)."""
    names = [vc.slugify(n) for n in cfg.get("vercel_names") or [] if vc.slugify(n)]
    if not names:
        die("site.json: нет vercel_names")
    base = names[0]
    for suffix in ("-pravila", "-sait", "-deti", "-2", "-3", "-4"):
        extra = vc.slugify(base + suffix)
        if extra and extra not in names:
            names.append(extra)
    return names


def resolve_domain(slug, cfg, phase="prepare"):
    """Проект Vercel + СВОБОДНЫЙ адрес: первое свободное имя из vercel_names, иначе новое.
    Домен прикрепляется к проекту (проба add_domain) — занятый чужой сайт отпадает."""
    token = require_env("VERCEL_TOKEN", phase)
    v = vc.Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    try:
        known = vc.known_projects()
        v.resolve_scope(known)
    except Exception as e:  # scope лучше определить, но не ронять публикацию
        log("::warning::resolve_scope: %s" % e)
    names = candidate_names(cfg)
    folder = "apps/" + slug
    project_name = cfg.get("vercel_project") or names[0]
    project = v.get_project(project_name)
    if project is None:
        try:
            project = v.create_project(project_name, folder, os.environ.get("GITHUB_REPOSITORY", ""))
        except vc.ApiError as e:
            die("создание проекта %s: HTTP %s %s" % (project_name, e.status, str(e)[:200]))
        log("создан проект %s (rootDirectory=%s)" % (project_name, folder))
    else:
        if (project.get("rootDirectory") or "") not in (folder, ""):
            die("проект %s принадлежит другой папке (%s)" % (project_name, project.get("rootDirectory")))
        log("проект %s уже есть — переиспользуем" % project_name)
    try:
        domain = vc.pick_domain(v, project["id"], names)
    except SystemExit as e:
        die("не осталось свободного имени: %s" % e)
    if domain not in v.domains(project["id"]):
        die("алиас %s не привязан к проекту %s" % (domain, project["name"]))
    log("настоящий адрес: https://%s (проект %s)" % (domain, project["name"]))
    return v, project, names, domain


def phase_prepare(slug):
    cfg = load_cfg(slug)
    # Сначала настоящий (свободный) адрес, потом счётчик — на этот адрес
    _, project, _, domain = resolve_domain(slug, cfg, "prepare")
    if not cfg.get("metrika_id"):
        metrika_token = require_env("YANDEX_METRIKA_TOKEN", "prepare")
        cfg["metrika_id"] = vc.create_metrika(metrika_token, cfg.get("title") or slug, domain)
        log("создан счётчик Метрики %s для %s" % (cfg["metrika_id"], domain))
    cfg["site_url"] = "https://" + domain
    cfg["vercel_project"] = project["name"]
    save_cfg(slug, cfg)
    log("site.json обновлён: site_url=%s metrika_id=%s" % (cfg["site_url"], cfg["metrika_id"]))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def http_check(url):
    """Проверка без следования редиректам: (status, headers)."""
    opener = urllib.request.build_opener(NoRedirect)
    req = urllib.request.Request(url, headers={"User-Agent": "factory-check"})
    try:
        with opener.open(req, timeout=30) as resp:
            return resp.status, dict(resp.headers)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers)


def phase_deploy(slug, sha, repo, repo_id):
    cfg = load_cfg(slug)
    if not cfg.get("metrika_id"):
        die("deploy: metrika_id пуст — сначала фаза prepare")
    if not sha or len(sha) != 40:
        die("deploy: нужен 40-символьный SHA из origin/main")

    v, project, _, domain = resolve_domain(slug, cfg, "deploy")
    folder = "apps/" + slug

    project_settings = {
        "framework": "nextjs",
        "rootDirectory": folder,
        "installCommand": "npm ci",
        "buildCommand": "npm run build",
        "outputDirectory": None,
        "commandForIgnoringBuildStep": None,
    }
    # Настройки проекта ДО деплоя: иначе сборка запускается в корне репо
    # и npm ci падает на корневом lock-файле (так упал первый zooquiz).
    try:
        v.patch_project(project["id"], project_settings)
        log("настройки проекта применены (rootDirectory=%s)" % folder)
    except vc.ApiError as e:
        log("::warning::patch_project: HTTP %s %s" % (e.status, str(e)[:150]))
    # ВАЖНО: деплой БЕЗ project_settings — per-deployment настройки ломают
    # rootDirectory (сборка уходит в корень репо). Настройки уже на проекте.
    try:
        dep = v.deploy(project, repo_id, sha)
    except vc.ApiError as e:
        die("POST /v13/deployments: HTTP %s %s" % (e.status, str(e)[:200]))
    log("деплой запущен: %s" % (dep.get("id") or dep.get("uid")))
    try:
        dep = vc.wait_ready(v, dep)
    except SystemExit as e:
        die(str(e))

    # Алиас должен принадлежать НАШЕМУ проекту (проверено в resolve_domain)
    if domain not in v.domains(project["id"]):
        die("алиас %s не привязан к проекту %s" % (domain, project["name"]))
    url = "https://" + domain
    log("алиас: %s" % url)

    # Проверка БЕЗ редиректов
    status, headers = http_check(url)
    if status != 200:
        die("проверка %s: HTTP %s (без редиректов)" % (url, status))
    if any(k.lower() == "x-vercel-error" for k in headers):
        die("проверка %s: заголовок x-vercel-error присутствует" % url)
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "factory-check"}), timeout=30) as resp:
            html = resp.read().decode("utf-8", "replace")
    except Exception as e:
        die("чтение HTML: %s" % e)
    for marker in ("mc.yandex.ru/metrika/tag.js", "k.src=r"):
        if marker not in html:
            die("в сыром HTML нет %s" % marker)
    # Наш счётчик на странице = алиас служит НАШЕМУ проекту, а не чужому сайту
    if ("ym(%s,'init'" % cfg["metrika_id"]) not in html:
        die("в сыром HTML нет ym(%s,'init' — это не наше приложение" % cfg["metrika_id"])

    cfg["site_url"] = url
    cfg["vercel_project"] = project["name"]
    save_cfg(slug, cfg)
    log("DONE %s -> %s (metrika_id=%s)" % (slug, url, cfg["metrika_id"]))


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("prepare", "deploy"):
        die("usage: vercel_publish.py prepare|deploy --app <slug> [--sha <40-hex>]")
    phase = sys.argv[1]
    slug = sha = None
    args = sys.argv[2:]
    i = 0
    while i < len(args):
        if args[i] == "--app":
            slug = args[i + 1]; i += 2
        elif args[i] == "--sha":
            sha = args[i + 1]; i += 2
        else:
            die("неизвестный аргумент %s" % args[i])
    if not slug or "/" in slug or ".." in slug:
        die("нужен --app <slug> без путей")
    if phase == "prepare":
        phase_prepare(slug)
    else:
        repo = os.environ.get("GITHUB_REPOSITORY", "")
        repo_id = os.environ.get("GITHUB_REPOSITORY_ID", "")
        if not repo or not repo_id:
            die("deploy: нужны GITHUB_REPOSITORY и GITHUB_REPOSITORY_ID")
        phase_deploy(slug, sha, repo, repo_id)


if __name__ == "__main__":
    main()
