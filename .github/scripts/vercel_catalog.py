#!/usr/bin/env python3
"""Publish new catalogs and manage the preferred Vercel domain for existing catalogs.

A "catalog" is any top-level folder with a site.json file. A catalog that has no
"vercel_project" key in site.json is treated as new. For every new catalog this script:

  1. creates a Vercel project (Root Directory = the folder, Framework = Other,
     linked to this GitHub repository) under the first free name from the candidate list;
  2. starts the first production deployment from the current commit and waits for it;
  3. picks the first free <name>.vercel.app subdomain from the same candidate list;
  4. optionally creates a Yandex Metrika counter (when YANDEX_METRIKA_TOKEN is set);
  5. writes site_url / vercel_project / metrika_id back into site.json and adds the folder
     to the root .vercelignore, so the CreatorDirectory project does not publish it.

The workflow then rebuilds the catalog pages and commits the result; that push makes Vercel
redeploy the catalog with correct canonical URLs and sitemap.

Candidate names come from site.json "vercel_names" (optional list). Without it they are
derived from the folder name: kids-directory -> kids, kids-catalog, kids-site, kids-hub, ...

Environment:
  VERCEL_TOKEN           required
  VERCEL_TEAM_ID         optional (only for team scopes)
  GITHUB_REPOSITORY      owner/repo (set by GitHub Actions)
  GITHUB_REPOSITORY_ID   numeric repository id (set by GitHub Actions)
  GITHUB_SHA             commit to deploy (set by GitHub Actions)
  YANDEX_METRIKA_TOKEN   optional OAuth token with metrika:write
  ONLY_FOLDER            optional: process just this folder; for a published catalog,
                         replace its domain with the first vercel_names alias
  PROBE_DOMAIN           optional: check a *.vercel.app alias on the selected published
                         catalog, then release the temporary assignment
  ASSIGN_PROJECT_NAME    optional: assign a project's latest ready production deployment
                         to its vercel.app alias without creating a deployment
  VERIFY_URL             optional: smoke-check an HTTPS *.vercel.app origin only
  NEW_PROJECT_NAME       optional: create a separate project for ONLY_FOLDER without
                         changing that catalog's existing site.json/project
  VERCEL_API / METRIKA_API / POLL_SECONDS / DEPLOY_TIMEOUT   overrides (used by tests)

Exit code 0 = nothing to do or everything published; 1 = an error (details printed).
"""
import json
import os
import random
import re
import string
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.environ.get("REPO_ROOT", os.path.join(os.path.dirname(__file__), "..", "..")))
API = os.environ.get("VERCEL_API", "https://api.vercel.com").rstrip("/")
METRIKA_API = os.environ.get("METRIKA_API", "https://api-metrika.yandex.net").rstrip("/")
POLL = float(os.environ.get("POLL_SECONDS", "10"))
DEPLOY_TIMEOUT = float(os.environ.get("DEPLOY_TIMEOUT", "900"))
IGNORE_BUILD = "git diff --quiet HEAD^ HEAD -- ."
NO_ACCESS = ("VERCEL_TOKEN is invalid, expired or has the wrong scope (HTTP %s). Create a token whose Scope is the "
             "account that owns talenook/wedwonders; for a team scope also set the Actions variable VERCEL_TEAM_ID.")
SKIP_DIRS = {".git", ".github", "node_modules", "api", "assets", "tools", "best", "docs"}


class ApiError(Exception):
    def __init__(self, status, body):
        self.status = status
        self.body = body
        super().__init__("HTTP %s: %s" % (status, str(body)[:500]))


def log(msg):
    print(msg, flush=True)


def request(method, url, token, body=None, auth="Bearer"):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", "%s %s" % (auth, token))
    req.add_header("Accept", "application/json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = raw.decode("utf-8", "replace")
        raise ApiError(e.code, parsed)


class Vercel:
    def __init__(self, token, team_id=""):
        self.token = token
        self.team_id = team_id

    def url(self, path, **query):
        if self.team_id:
            query["teamId"] = self.team_id
        q = ("?" + urllib.parse.urlencode(query)) if query else ""
        return API + path + q

    def call(self, method, path, body=None, **query):
        return request(method, self.url(path, **query), self.token, body)

    def resolve_scope(self, known_projects):
        """Without VERCEL_TEAM_ID: find the scope (personal or a team) that owns the existing catalogs."""
        if self.team_id or not known_projects:
            return self.team_id
        probe = known_projects[0]

        def owns_all():
            return all(self.get_project(n) for n in known_projects)

        if owns_all():
            return ""
        try:
            teams = self.call("GET", "/v2/teams", limit="100").get("teams", [])
        except ApiError as e:
            log("  could not list teams (HTTP %s)" % e.status)
            return ""
        for t in teams:
            self.team_id = t.get("id", "")
            if self.team_id and owns_all():
                log("  existing project '%s' lives in team '%s' (%s); using that scope"
                    % (probe, t.get("slug") or t.get("name"), self.team_id))
                return self.team_id
        self.team_id = ""
        log("  ::warning::existing project '%s' was not found in any scope the token can see" % probe)
        return ""

    def get_project(self, name):
        try:
            return self.call("GET", "/v9/projects/" + urllib.parse.quote(name))
        except ApiError as e:
            if e.status == 404:
                return None
            raise

    def create_project(self, name, root_dir, repo):
        return self.call("POST", "/v11/projects", {
            "name": name,
            "rootDirectory": root_dir,
            "framework": None,
            "gitRepository": {"type": "github", "repo": repo},
        })

    def deploy(self, project, repo_id, sha, project_settings=None):
        body = {
            "name": project["name"],
            "project": project["id"],
            "target": "production",
            "gitSource": {"type": "github", "repoId": int(repo_id), "ref": "main", "sha": sha},
        }
        if project_settings is not None:
            body["projectSettings"] = project_settings
        return self.call("POST", "/v13/deployments", body,
                         skipAutoDetectionConfirmation="1", forceNew="1")

    def get_deployment(self, dep_id):
        return self.call("GET", "/v13/deployments/" + urllib.parse.quote(dep_id))

    def deployments(self, project_id):
        data = self.call("GET", "/v7/deployments", projectId=project_id, target="production", limit="20")
        return data.get("deployments", [])

    def assign_alias(self, deployment_id, domain):
        return self.call("POST", "/v2/deployments/%s/aliases" % urllib.parse.quote(deployment_id, safe=""),
                         {"alias": domain})

    def promote_deployment(self, project_id, deployment_id):
        return self.call("POST", "/v10/projects/%s/promote/%s" % (
            urllib.parse.quote(project_id, safe=""), urllib.parse.quote(deployment_id, safe="")))

    def deployment_aliases(self, deployment_id):
        return self.call("GET", "/v2/deployments/%s/aliases" % urllib.parse.quote(deployment_id, safe=""))

    def domains(self, project_id):
        data = self.call("GET", "/v9/projects/%s/domains" % urllib.parse.quote(project_id))
        return [d.get("name", "") for d in data.get("domains", [])]

    def project_domain(self, project_id, domain):
        return self.call("GET", "/v9/projects/%s/domains/%s" % (
            urllib.parse.quote(project_id, safe=""), urllib.parse.quote(domain, safe="")))

    def promotion_aliases(self, project_id):
        return self.call("GET", "/v1/projects/%s/promote/aliases" % urllib.parse.quote(project_id, safe=""),
                         limit="20")

    def get_alias(self, domain, project_id):
        return self.call("GET", "/v4/aliases/%s" % urllib.parse.quote(domain, safe=""), projectId=project_id)

    def delete_alias(self, alias_id):
        return self.call("DELETE", "/v2/aliases/%s" % urllib.parse.quote(alias_id, safe=""))

    def add_domain(self, project_id, domain):
        return self.call("POST", "/v10/projects/%s/domains" % urllib.parse.quote(project_id), {"name": domain})

    def remove_domain(self, project_id, domain):
        return self.call("DELETE", "/v9/projects/%s/domains/%s" % (
            urllib.parse.quote(project_id, safe=""), urllib.parse.quote(domain, safe="")))

    def patch_project(self, project_id, body):
        return self.call("PATCH", "/v9/projects/" + urllib.parse.quote(project_id), body)


def slugify(s):
    s = re.sub(r"[^a-z0-9-]+", "-", s.lower()).strip("-")
    s = re.sub(r"-{2,}", "-", s)
    return s[:52].strip("-")


def candidates(folder, cfg):
    names = [slugify(n) for n in cfg.get("vercel_names") or [] if slugify(n)]
    if not names:
        base = slugify(re.sub(r"-(directory|catalog|site)$", "", folder)) or slugify(folder) or "catalog"
        names = [base] + [base + suf for suf in ("-catalog", "-site", "-hub", "-guide")]
    rnd = "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(4))
    names.append(names[0] + "-" + rnd)
    seen, out = set(), []
    for n in names:
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


def known_projects():
    out = []
    for name in sorted(os.listdir(ROOT)):
        site = os.path.join(ROOT, name, "site.json")
        if not name.startswith(".") and os.path.isfile(site):
            try:
                proj = json.load(open(site, encoding="utf-8")).get("vercel_project")
            except ValueError:
                proj = None
            if proj:
                out.append(proj)
    return out


def find_catalogs(only=""):
    out = []
    for name in sorted(os.listdir(ROOT)):
        path = os.path.join(ROOT, name)
        if name.startswith(".") or name in SKIP_DIRS or not os.path.isdir(path):
            continue
        if only and name != only:
            continue
        site = os.path.join(path, "site.json")
        if not os.path.isfile(site):
            continue
        with open(site, encoding="utf-8") as f:
            cfg = json.load(f)
        if cfg.get("vercel_project"):
            log("- %s: already published as Vercel project '%s', skipping" % (name, cfg["vercel_project"]))
            continue
        out.append((name, site, cfg))
    return out


def find_published_catalog(folder):
    """Return one explicitly requested, already-published catalog without following path input."""
    if not folder or folder.startswith(".") or "/" in folder or "\\" in folder:
        return None
    directory = os.path.abspath(os.path.join(ROOT, folder))
    if os.path.dirname(directory) != ROOT:
        return None
    site = os.path.join(directory, "site.json")
    if not os.path.isfile(site):
        return None
    with open(site, encoding="utf-8") as f:
        cfg = json.load(f)
    return (folder, site, cfg) if cfg.get("vercel_project") else None


def update_published_domain(v, folder, site_path, cfg):
    """Set one preferred *.vercel.app alias and remove the project's other domain aliases."""
    project_name = cfg.get("vercel_project")
    project = v.get_project(project_name) if project_name else None
    if not project:
        raise SystemExit("Published Vercel project '%s' was not found; no domain was changed." % (project_name or ""))
    names = candidates(folder, cfg)
    domain = names[0] + ".vercel.app"
    current = v.domains(project["id"])
    added = False
    if domain not in current:
        try:
            v.add_domain(project["id"], domain)
            added = True
            log("  attached requested domain %s" % domain)
        except ApiError as e:
            if e.status in (400, 409):
                raise SystemExit("Requested domain %s is unavailable; existing project domains were kept." % domain)
            raise

    old_domains = [old for old in current if old and old != domain]
    removed = []
    try:
        for old in old_domains:
            try:
                v.remove_domain(project["id"], old)
            except ApiError as e:
                if e.status == 404:
                    continue
                raise
            removed.append(old)
            log("  removed previous domain %s" % old)
    except ApiError as e:
        rollback_failures = []
        for old in reversed(removed):
            try:
                v.add_domain(project["id"], old)
            except ApiError:
                rollback_failures.append(old)
        if added:
            try:
                v.remove_domain(project["id"], domain)
            except ApiError:
                rollback_failures.append(domain)
        detail = " Rollback could not restore: %s." % ", ".join(rollback_failures) if rollback_failures else ""
        raise SystemExit("Could not remove all previous domains; tried to restore the original aliases.%s" % detail) from e

    remaining = v.domains(project["id"])
    if domain not in remaining or any(alias != domain for alias in remaining):
        raise SystemExit("Domain cleanup verification failed; project domains are: %s" % ", ".join(remaining))
    log("  verified project domains: %s" % domain)

    cfg["site_url"] = "https://" + domain
    with open(site_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
        f.write("\n")
    log("  DONE: %s now uses only %s" % (folder, cfg["site_url"]))
    return domain


def probe_published_domain(v, cfg, value):
    """Check a Vercel alias by briefly adding then releasing it; preserve existing aliases."""
    base = value.strip().lower()
    suffix = ".vercel.app"
    if base.endswith(suffix):
        base = base[:-len(suffix)]
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,50}[a-z0-9])?", base):
        raise SystemExit("PROBE_DOMAIN must be a Vercel subdomain name, such as wonderpath-quest.")
    domain = base + suffix

    project_name = cfg.get("vercel_project")
    project = v.get_project(project_name) if project_name else None
    if not project:
        raise SystemExit("Published Vercel project '%s' was not found; no domain was changed." % (project_name or ""))
    project_id = project["id"]
    original = v.domains(project_id)
    if domain in original:
        log("::notice::%s is already attached to the selected project." % domain)
        return "already-attached"

    try:
        v.add_domain(project_id, domain)
    except ApiError as e:
        if e.status in (400, 409):
            log("::warning::%s is unavailable for this Vercel account (HTTP %s)." % (domain, e.status))
            return "unavailable"
        raise

    log("  temporary domain assignment succeeded for %s" % domain)
    try:
        v.remove_domain(project_id, domain)
    except ApiError as e:
        raise SystemExit("Could not release temporary domain %s (HTTP %s); review the project aliases." %
                         (domain, e.status)) from e

    remaining = v.domains(project_id)
    if domain in remaining or set(remaining) != set(original):
        raise SystemExit("Domain probe cleanup verification failed; project domains are: %s" % ", ".join(remaining))
    log("::notice::%s is available; temporary assignment was removed and existing aliases were preserved." % domain)
    return "available"


def find_or_create_project(v, folder, names, repo):
    for name in names:
        try:
            existing = v.get_project(name)
        except ApiError as e:
            if e.status in (401, 403):
                raise SystemExit(NO_ACCESS % e.status)
            raise
        if existing:
            if (existing.get("rootDirectory") or "") == folder:
                log("  project '%s' already exists for this folder, reusing it" % name)
                return existing
            log("  project name '%s' is used by another project, trying the next one" % name)
            continue
        try:
            proj = v.create_project(name, folder, repo)
            log("  created Vercel project '%s'" % name)
            return proj
        except ApiError as e:
            if e.status in (400, 409):
                log("  cannot create '%s' (%s), trying the next name" % (name, e))
                continue
            if e.status in (401, 403):
                raise SystemExit(NO_ACCESS % e.status)
            raise
    raise SystemExit("No free project name among: %s. Add other names to site.json 'vercel_names'." % ", ".join(names))


def wait_ready(v, dep):
    dep_id = dep.get("id") or dep.get("uid")
    started = time.time()
    state = dep.get("readyState") or dep.get("status") or "QUEUED"
    while state not in ("READY", "ERROR", "CANCELED"):
        if time.time() - started > DEPLOY_TIMEOUT:
            raise SystemExit("Deployment %s did not finish in %d s (last state %s)" % (dep_id, DEPLOY_TIMEOUT, state))
        time.sleep(POLL)
        dep = v.get_deployment(dep_id)
        state = dep.get("readyState") or dep.get("status") or state
        log("  deployment %s: %s" % (dep_id, state))
    if state != "READY":
        raise SystemExit("First deployment failed (%s). Open the Vercel project to see the build log." % state)
    return dep


def pick_domain(v, project_id, names):
    current = v.domains(project_id)
    for name in names:
        domain = name + ".vercel.app"
        if domain in current:
            return domain
        try:
            v.add_domain(project_id, domain)
            log("  subdomain %s is free, attached it" % domain)
            return domain
        except ApiError as e:
            log("  subdomain %s is not available (HTTP %s)" % (domain, e.status))
    own = sorted((d for d in current if d.endswith(".vercel.app")), key=len)
    if own:
        log("  no preferred subdomain was free, keeping %s" % own[0])
        return own[0]
    raise SystemExit("The project has no *.vercel.app domain; check the project in Vercel.")


def create_separate_project(v, folder, project_name, repo, repo_id, sha):
    """Create or redeploy a distinct Next.js project without changing the catalog's current project."""
    if not project_name or slugify(project_name) != project_name:
        raise SystemExit("NEW_PROJECT_NAME must be a lowercase Vercel project slug, such as wonderpath-quest.")
    project = v.get_project(project_name)
    reusing_project = project is not None
    if project:
        if (project.get("rootDirectory") or "") != folder:
            raise SystemExit("Vercel project '%s' already exists for a different source folder; refusing to modify it." % project_name)
        log("  reusing the separate Vercel project '%s' for %s/" % (project_name, folder))
    else:
        try:
            project = v.create_project(project_name, folder, repo)
        except ApiError as e:
            if e.status in (400, 409):
                raise SystemExit("Could not create new Vercel project '%s': %s" % (project_name, e)) from e
            raise
        log("  created separate Vercel project '%s' for %s/" % (project_name, folder))

    project_id = project["id"]
    project_settings = {
        "framework": "nextjs",
        "rootDirectory": folder,
        "buildCommand": "npm run build",
        "installCommand": "npm ci",
        "outputDirectory": None,
        "commandForIgnoringBuildStep": None,
    }
    try:
        patch_response = v.patch_project(project_id, project_settings)
        if isinstance(patch_response, dict):
            mismatches = {
                key: {"expected": expected, "actual": patch_response[key]}
                for key, expected in project_settings.items()
                if key in patch_response and patch_response[key] != expected
            }
            if mismatches:
                raise SystemExit("Vercel project settings PATCH response did not match the request: %s" %
                                 json.dumps(mismatches, ensure_ascii=False, sort_keys=True))
            omitted = [key for key in project_settings if key not in patch_response]
            if omitted:
                log("  ::warning::project settings PATCH response omitted %s; the deployment request will still "
                    "include the explicit projectSettings" % ", ".join(omitted))
        else:
            log("  ::warning::project settings PATCH returned no project object; the deployment request will still "
                "include the explicit projectSettings")
        log("  configured the project to build the Next.js app in %s/" % folder)
    except ApiError as e:
        raise SystemExit("Could not configure the new project for Next.js: %s" % e) from e

    requested_domain = project_name + ".vercel.app"
    current = v.domains(project_id)
    if reusing_project:
        if requested_domain not in current:
            raise SystemExit("Expected domain %s is not attached to existing project '%s'; refusing to change domains." %
                             (requested_domain, project_name))
        log("  verified existing project domain %s; leaving all project domains unchanged" % requested_domain)
    else:
        added = False
        if requested_domain not in current:
            try:
                v.add_domain(project_id, requested_domain)
                added = True
                current.append(requested_domain)
                log("  attached requested project domain %s" % requested_domain)
            except ApiError as e:
                if e.status in (400, 409):
                    raise SystemExit("Requested domain %s became unavailable; the new project was created but not deployed." %
                                     requested_domain) from e
                raise

        removed = []
        try:
            for old in [d for d in current if d and d != requested_domain]:
                v.remove_domain(project_id, old)
                removed.append(old)
                log("  removed temporary/default project alias %s" % old)
        except ApiError as e:
            rollback_failures = []
            for old in reversed(removed):
                try:
                    v.add_domain(project_id, old)
                except ApiError:
                    rollback_failures.append(old)
            if added:
                try:
                    v.remove_domain(project_id, requested_domain)
                except ApiError:
                    rollback_failures.append(requested_domain)
            detail = " Rollback could not restore: %s." % ", ".join(rollback_failures) if rollback_failures else ""
            raise SystemExit("Could not set the new project's requested domain; tried to restore its initial aliases.%s" % detail) from e

        remaining = v.domains(project_id)
        if remaining != [requested_domain]:
            raise SystemExit("New project domain verification failed; project domains are: %s" % ", ".join(remaining))

    dep = v.deploy(project, repo_id, sha, project_settings=project_settings)
    deployment_id = dep.get("id") or dep.get("uid")
    write_output("new_deployment_id", deployment_id or "")
    log("  started production deployment %s" % (deployment_id or "ID not returned"))
    wait_ready(v, dep)
    log("  ignored-build-step is disabled for this Next.js project")
    log("  DONE: new project %s -> https://%s" % (project_name, requested_domain))
    return "https://" + requested_domain


def refresh_deployment_alias(v, project, deployment_id, domain):
    """Recreate only this project's alias after validating ownership, refreshing stale routing state."""
    project_id = project["id"]
    try:
        existing = v.get_alias(domain, project_id)
    except ApiError as e:
        if e.status == 404:
            existing = None
        else:
            raise

    if existing:
        existing_project = existing.get("projectId")
        existing_deployment = existing.get("deploymentId")
        if existing_project not in (None, project_id):
            raise SystemExit("Alias %s belongs to another project; refusing to delete it." % domain)
        if existing_project is None and existing_deployment not in (None, deployment_id):
            raise SystemExit("Alias %s is mapped to a different deployment with no project owner; refusing to delete it." % domain)
        alias_id = existing.get("uid")
        if not alias_id:
            raise SystemExit("Vercel returned no alias ID for %s; refusing to delete it." % domain)
        log("::notice::refreshing existing alias %s (uid=%s deployment=%s)." %
            (domain, alias_id, existing_deployment))
        try:
            v.delete_alias(alias_id)
        except ApiError as e:
            if e.status != 404:
                raise SystemExit("Could not clear stale alias %s: %s" % (domain, e)) from e
        if domain not in v.domains(project_id):
            try:
                v.add_domain(project_id, domain)
            except ApiError as e:
                raise SystemExit("Alias %s was cleared but its project-domain association could not be restored: %s" %
                                 (domain, e)) from e
            if domain not in v.domains(project_id):
                raise SystemExit("Alias %s was cleared but Vercel did not retain the project-domain association." % domain)

    result = v.assign_alias(deployment_id, domain)
    assigned = result.get("alias")
    if assigned and assigned != domain:
        raise SystemExit("Vercel assigned unexpected alias %s instead of %s." % (assigned, domain))
    return result


def wait_for_promotion_alias(v, project_id, domain, timeout=90):
    """Wait until Vercel confirms the production alias is mapped to the promoted deployment."""
    started = time.time()
    last_status = None
    while True:
        try:
            aliases = v.promotion_aliases(project_id).get("aliases", [])
        except ApiError as e:
            log("::warning::could not check promotion alias status: %s" % e)
            return "unknown"
        matches = [a for a in aliases if a.get("alias") == domain]
        if not matches:
            log("::warning::no promotion alias status was returned for %s." % domain)
            return "missing"
        status = matches[-1].get("status") or "unknown"
        if status != last_status:
            log("::notice::promotion alias status for %s: %s" % (domain, status))
            last_status = status
        if status == "completed":
            return status
        if status == "failed":
            raise SystemExit("Vercel failed to map %s during production promotion." % domain)
        if time.time() - started >= timeout:
            log("::warning::promotion alias %s remained %s after %d seconds." % (domain, status, timeout))
            return status
        time.sleep(3)


def assign_latest_production_alias(v, folder, project_name):
    """Promote the latest ready production deployment and route the project's vercel.app alias."""
    if not project_name or slugify(project_name) != project_name:
        raise SystemExit("ASSIGN_PROJECT_NAME must be a lowercase Vercel project slug.")
    project = v.get_project(project_name)
    if not project:
        raise SystemExit("Vercel project '%s' was not found; no alias was changed." % project_name)
    if (project.get("rootDirectory") or "") != folder:
        raise SystemExit("Vercel project '%s' belongs to a different source folder; refusing to change its alias." % project_name)

    domain = project_name + ".vercel.app"
    if domain not in v.domains(project["id"]):
        raise SystemExit("Domain %s is not attached to project '%s'; refusing to change aliases." % (domain, project_name))
    ready = [d for d in v.deployments(project["id"]) if d.get("readyState") == "READY"]
    if not ready:
        raise SystemExit("Project '%s' has no ready production deployment to assign." % project_name)
    preferred = [d for d in ready if d.get("readySubstate") == "PROMOTED"] or ready
    deployment = max(preferred, key=lambda d: int(d.get("createdAt") or 0))
    deployment_id = deployment.get("uid") or deployment.get("id")
    if not deployment_id:
        raise SystemExit("The latest ready deployment did not include an ID; no alias was changed.")

    log("::notice::selected existing deployment %s: target=%s readyState=%s readySubstate=%s createdAt=%s." %
        (deployment_id, deployment.get("target"), deployment.get("readyState"),
         deployment.get("readySubstate"), deployment.get("createdAt")))
    if deployment.get("readySubstate") == "PROMOTED":
        log("::notice::deployment is already the current production deployment; no promotion request is needed.")
    else:
        try:
            v.promote_deployment(project["id"], deployment_id)
            log("::notice::requested promotion of existing deployment %s without creating a deployment." % deployment_id)
            wait_for_promotion_alias(v, project["id"], domain)
        except ApiError as e:
            detail = json.dumps(e.body).lower()
            if e.status == 409 and "current production deployment" in detail:
                log("::notice::deployment is already current in production; no promotion request is needed.")
            else:
                raise SystemExit("Could not promote existing production deployment %s: %s" % (deployment_id, e)) from e

    result = refresh_deployment_alias(v, project, deployment_id, domain)
    assigned = result.get("alias")
    if assigned and assigned != domain:
        raise SystemExit("Vercel assigned unexpected alias %s instead of %s." % (assigned, domain))
    log("::notice::assigned %s to ready production deployment %s (%s); aliasUid=%s oldDeployment=%s." %
        (domain, deployment_id, deployment.get("url") or "URL not returned",
         result.get("uid"), result.get("oldDeploymentId") or "none"))

    try:
        domain_info = v.project_domain(project["id"], domain)
        checks = ",".join("%s:%s" % (item.get("type"), item.get("reason"))
                           for item in domain_info.get("verification", [])) or "none"
        log("::notice::project domain record: project=%s name=%s verified=%s redirect=%s gitBranch=%s customEnvironment=%s verification=%s" %
            (domain_info.get("projectId"), domain_info.get("name"), domain_info.get("verified"),
             domain_info.get("redirect"), domain_info.get("gitBranch"),
             domain_info.get("customEnvironmentId"), checks))
    except ApiError as e:
        log("::warning::could not read the project domain record: %s" % e)

    try:
        promotion_aliases = v.promotion_aliases(project["id"]).get("aliases", [])
        matches = [a for a in promotion_aliases if a.get("alias") == domain]
        if matches:
            log("::notice::last promotion alias status: alias=%s status=%s id=%s" %
                (domain, matches[-1].get("status"), matches[-1].get("id")))
        else:
            log("::notice::no promotion alias record for %s." % domain)
    except ApiError as e:
        log("::warning::could not read promotion alias status: %s" % e)

    try:
        deployment_aliases = v.deployment_aliases(deployment_id).get("aliases", [])
        matches = [a for a in deployment_aliases if a.get("alias") == domain]
        if matches:
            alias = matches[-1]
            log("::notice::deployment alias record: alias=%s uid=%s redirect=%s" %
                (alias.get("alias"), alias.get("uid"), alias.get("redirect")))
        else:
            log("::warning::assigned alias is absent from the deployment alias list.")
    except ApiError as e:
        log("::warning::could not read deployment aliases: %s" % e)

    try:
        aliases = v.call("GET", "/v4/aliases", domain=domain, limit="10").get("aliases", [])
        matches = [a for a in aliases if a.get("alias") == domain]
        if matches:
            alias = max(matches, key=lambda a: int(a.get("updatedAt") or a.get("createdAt") or 0))
            log("::notice::global alias record: uid=%s project=%s deployment=%s deploymentUrl=%s redirect=%s" %
                (alias.get("uid"), alias.get("projectId"), alias.get("deploymentId"),
                 (alias.get("deployment") or {}).get("url"), alias.get("redirect")))
            if alias.get("projectId") != project["id"] or alias.get("deploymentId") != deployment_id:
                log("::warning::Vercel alias record does not match the requested project/deployment (expected %s/%s)." %
                    (project["id"], deployment_id))
        else:
            log("::warning::Vercel accepted alias assignment but global alias listing returned no matching record.")
    except ApiError as e:
        log("::warning::could not read the global alias record: %s" % e)

    try:
        alias = v.get_alias(domain, project["id"])
        log("::notice::alias detail lookup: uid=%s project=%s deployment=%s deploymentUrl=%s redirect=%s createdAt=%s deletedAt=%s updatedAt=%s" %
            (alias.get("uid"), alias.get("projectId"), alias.get("deploymentId"),
             (alias.get("deployment") or {}).get("url"), alias.get("redirect"),
             alias.get("createdAt"), alias.get("deletedAt"), alias.get("updatedAt")))
    except ApiError as e:
        log("::warning::alias detail lookup failed: %s" % e)
    return domain


def create_metrika(token, title, domain):
    data = request("POST", METRIKA_API + "/management/v1/counters", token,
                   {"counter": {"name": title, "site2": {"site": domain}}}, auth="OAuth")
    return str(data["counter"]["id"])


def ensure_vercelignore(folder):
    path = os.path.join(ROOT, ".vercelignore")
    lines = open(path, encoding="utf-8").read().splitlines() if os.path.exists(path) else []
    entry = "/" + folder
    if entry not in lines:
        lines.append(entry)
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        log("  added %s to the root .vercelignore" % entry)


def write_output(key, value):
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write("%s=%s\n" % (key, value))


def check_secrets():
    """CHECK_ONLY=1: verify the secrets without creating anything. Returns an exit code."""
    ok = True
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    if not token:
        log("::error::VERCEL_TOKEN: missing")
        ok = False
    else:
        v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
        try:
            known = known_projects()
            team = v.resolve_scope(known)
            projects = v.call("GET", "/v9/projects", limit="100").get("projects", [])
            names = sorted(p.get("name", "") for p in projects)
            log("::notice::VERCEL_TOKEN: OK, scope=%s, sees %d project(s): %s"
                % (team or "personal", len(names), ", ".join(names)))
            missing = [k for k in known if k not in names]
            if missing:
                log("::warning::VERCEL_TOKEN works but does not see %s - wrong token Scope?" % ", ".join(missing))
                ok = False
        except ApiError as e:
            log("::error::VERCEL_TOKEN: rejected by Vercel (HTTP %s). %s" % (e.status, NO_ACCESS % e.status))
            ok = False
    mtok = os.environ.get("YANDEX_METRIKA_TOKEN", "").strip()
    if not mtok:
        log("YANDEX_METRIKA_TOKEN: not set (optional, counters will not be created automatically)")
    else:
        try:
            data = request("GET", METRIKA_API + "/management/v1/counters?per_page=100", mtok, auth="OAuth")
            ids = [str(c.get("id")) for c in data.get("counters", [])]
            log("::notice::YANDEX_METRIKA_TOKEN: OK, the token sees %d counter(s): %s" % (len(ids), ", ".join(ids)))
        except ApiError as e:
            if e.status == 401:
                log("::error::YANDEX_METRIKA_TOKEN: invalid or expired (HTTP 401)")
                ok = False
            else:
                log("::warning::YANDEX_METRIKA_TOKEN: accepted but cannot list counters (HTTP %s); "
                    "creating counters may still work if the app has metrika:write" % e.status)
    return 0 if ok else 1


def main():
    if os.environ.get("CHECK_ONLY", "").strip().lower() in ("1", "true", "yes"):
        return check_secrets()
    verify_url = os.environ.get("VERIFY_URL", "").strip()
    if verify_url:
        if not re.fullmatch(r"https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app/?", verify_url):
            raise SystemExit("VERIFY_URL must be the HTTPS origin of a *.vercel.app site.")
        url = verify_url.rstrip("/")
        write_output("new_project_url", url)
        write_output("published", "")
        log("::notice::HTTP verification requested for %s." % url)
        return 0

    token = os.environ.get("VERCEL_TOKEN", "").strip()
    only_folder = os.environ.get("ONLY_FOLDER", "").strip()
    assign_project_name = os.environ.get("ASSIGN_PROJECT_NAME", "").strip()
    if assign_project_name:
        if not only_folder or not find_published_catalog(only_folder):
            raise SystemExit("ONLY_FOLDER must select a published source folder when ASSIGN_PROJECT_NAME is used.")
        if not token:
            log("::error::Secret VERCEL_TOKEN is missing. Add it in Settings -> Secrets and variables -> Actions.")
            return 1
        v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
        v.resolve_scope(known_projects())
        domain = assign_latest_production_alias(v, only_folder, assign_project_name)
        url = "https://" + domain
        write_output("new_project_url", url)
        write_output("published", "")
        step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if step_summary:
            with open(step_summary, "a", encoding="utf-8") as f:
                f.write("## Assigned production alias\n\n| Project | Source folder | URL |\n|---|---|---|\n| %s | %s | %s |\n" %
                        (assign_project_name, only_folder, url))
        return 0

    new_project_name = os.environ.get("NEW_PROJECT_NAME", "").strip()
    if new_project_name:
        if not only_folder:
            raise SystemExit("ONLY_FOLDER must select a source folder when NEW_PROJECT_NAME is used.")
        existing = find_published_catalog(only_folder)
        if not existing:
            raise SystemExit("Source folder '%s' is not a published catalog; refusing to create a separate project." % only_folder)
        if not token:
            log("::error::Secret VERCEL_TOKEN is missing. Add it in Settings -> Secrets and variables -> Actions.")
            return 1
        repo = os.environ.get("GITHUB_REPOSITORY", "")
        repo_id = os.environ.get("GITHUB_REPOSITORY_ID", "")
        sha = os.environ.get("GITHUB_SHA", "")
        if not (repo and repo_id and sha):
            log("::error::GITHUB_REPOSITORY, GITHUB_REPOSITORY_ID and GITHUB_SHA must be set (run inside GitHub Actions).")
            return 1
        v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
        v.resolve_scope(known_projects())
        url = create_separate_project(v, only_folder, new_project_name, repo, repo_id, sha)
        write_output("new_project_url", url)
        write_output("published", "")
        step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if step_summary:
            with open(step_summary, "a", encoding="utf-8") as f:
                f.write("## Separate Vercel project created\n\n| Project | Source folder | URL |\n|---|---|---|\n| %s | %s | %s |\n" %
                        (new_project_name, only_folder, url))
        return 0

    catalogs = find_catalogs(only_folder)
    if not catalogs and only_folder:
        existing = find_published_catalog(only_folder)
        if existing:
            if not token:
                log("::error::Secret VERCEL_TOKEN is missing. Add it in Settings -> Secrets and variables -> Actions.")
                return 1
            folder, site_path, cfg = existing
            v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
            v.resolve_scope(known_projects())
            probe_domain = os.environ.get("PROBE_DOMAIN", "").strip()
            if probe_domain:
                result = probe_published_domain(v, cfg, probe_domain)
                write_output("domain_availability", result)
                write_output("published", "")
                step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
                if step_summary:
                    with open(step_summary, "a", encoding="utf-8") as f:
                        f.write("## Vercel domain availability check\n\n- %s: %s\n" %
                                (probe_domain, result))
                return 0
            domain = update_published_domain(v, folder, site_path, cfg)
            write_output("published", folder)
            step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
            if step_summary:
                with open(step_summary, "a", encoding="utf-8") as f:
                    f.write("## Updated Vercel domain\n\n| Folder | Vercel project | URL |\n|---|---|---|\n| %s | %s | https://%s |\n" % (folder, cfg["vercel_project"], domain))
            return 0
    if not catalogs:
        log("No new catalogs to publish.")
        write_output("published", "")
        return 0
    if not token:
        log("::error::Secret VERCEL_TOKEN is missing. Add it in Settings -> Secrets and variables -> Actions.")
        return 1
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    repo_id = os.environ.get("GITHUB_REPOSITORY_ID", "")
    sha = os.environ.get("GITHUB_SHA", "")
    if not (repo and repo_id and sha):
        log("::error::GITHUB_REPOSITORY, GITHUB_REPOSITORY_ID and GITHUB_SHA must be set (run inside GitHub Actions).")
        return 1
    v = Vercel(token, os.environ.get("VERCEL_TEAM_ID", "").strip())
    v.resolve_scope(known_projects())
    metrika_token = os.environ.get("YANDEX_METRIKA_TOKEN", "").strip()
    published = []
    summary = ["| Folder | Vercel project | URL | Metrika |", "|---|---|---|---|"]
    for folder, site_path, cfg in catalogs:
        log("== %s ==" % folder)
        names = candidates(folder, cfg)
        log("  candidate names: %s" % ", ".join(names))
        project = find_or_create_project(v, folder, names, repo)
        dep = v.deploy(project, repo_id, sha)
        log("  started deployment %s" % (dep.get("id") or dep.get("uid")))
        wait_ready(v, dep)
        domain = pick_domain(v, project["id"], [project["name"]] + [n for n in names if n != project["name"]])
        try:
            v.patch_project(project["id"], {"commandForIgnoringBuildStep": IGNORE_BUILD})
            log("  builds will be skipped when a commit does not touch %s/" % folder)
        except ApiError as e:
            log("  ::warning::could not set the ignored build step: %s" % e)
        if metrika_token and not cfg.get("metrika_id"):
            try:
                cfg["metrika_id"] = create_metrika(metrika_token, cfg.get("title") or project["name"], domain)
                log("  created Yandex Metrika counter %s" % cfg["metrika_id"])
            except (ApiError, KeyError, ValueError) as e:
                log("  ::warning::Yandex Metrika counter was not created: %s" % e)
        cfg["site_url"] = "https://" + domain
        cfg["vercel_project"] = project["name"]
        with open(site_path, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
            f.write("\n")
        ensure_vercelignore(folder)
        published.append(folder)
        summary.append("| %s | %s | %s | %s |" % (folder, project["name"], cfg["site_url"], cfg.get("metrika_id") or "-"))
        log("  DONE: %s -> %s" % (folder, cfg["site_url"]))
    write_output("published", " ".join(published))
    step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if step_summary:
        with open(step_summary, "a", encoding="utf-8") as f:
            f.write("## Published catalogs\n\n" + "\n".join(summary) + "\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ApiError as e:
        log("::error::Vercel API error: %s" % e)
        sys.exit(1)
    except SystemExit as e:
        if isinstance(e.code, str):
            log("::error::%s" % e.code)
            sys.exit(1)
        raise
