"""Offline test for vercel_catalog.py against a fake Vercel + Metrika API.

Run: python .github/scripts/test_vercel_catalog.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = {
    "projects": {
        "busy": {"id": "prj_busy", "name": "busy", "rootDirectory": "other"},
        "wonderpath": {"id": "prj_wonderpath", "name": "wonderpath", "rootDirectory": "wonderpath"},
        "blocked": {"id": "prj_blocked", "name": "blocked", "rootDirectory": "blocked"},
    },
    "global_domains": {"busy.vercel.app", "pets.vercel.app", "wonderpath-app.vercel.app", "blocked-old.vercel.app", "taken.vercel.app"},  # taken by other accounts
    "domains": {"prj_wonderpath": ["wonderpath-app.vercel.app"], "prj_blocked": ["blocked-old.vercel.app"]},
    "deploy_polls": 0,
    "deployments": [],
    "deployment_requests": [],
    "aliases_assigned": [],
    "aliases_deleted": [],
    "promotions": [],
    "patched": [],
    "metrika": [],
    "auth": set(),
    "writes": [],
}


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, obj):
        raw = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(raw)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n)) if n else {}

    def do_GET(self):
        STATE["auth"].add(self.headers.get("Authorization"))
        path = self.path.split("?")[0]
        parts = path.strip("/").split("/")
        team = "teamId=team_1" in self.path
        if parts == ["v2", "teams"]:
            return self.send(200, {"teams": [{"id": "team_0", "slug": "empty"}, {"id": "team_1", "slug": "kb"}]})
        if parts[:2] == ["v9", "projects"] and len(parts) == 3 and parts[2] == "old":
            return self.send(200, {"id": "prj_old", "name": "old"}) if team else self.send(404, {})
        if parts == ["v9", "projects"]:
            if team:
                return self.send(200, {"projects": list(STATE["projects"].values()) + [{"name": "old"}]})
            return self.send(200, {"projects": list(STATE["projects"].values())})
        if path == "/management/v1/counters":
            return self.send(200, {"counters": [{"id": 777}]})
        if parts[:2] == ["v9", "projects"] and len(parts) == 3:
            p = STATE["projects"].get(parts[2])
            return self.send(200, p) if p else self.send(404, {"error": {"code": "not_found"}})
        if len(parts) == 5 and parts[:2] == ["v9", "projects"] and parts[3] == "domains":
            project_id, domain = parts[2], parts[4]
            if domain not in STATE["domains"].get(project_id, []):
                return self.send(404, {})
            return self.send(200, {
                "projectId": project_id, "name": domain, "apexName": "vercel.app",
                "verified": True, "verification": [], "redirect": None,
                "gitBranch": None, "customEnvironmentId": None,
            })
        if parts[:2] == ["v9", "projects"] and parts[3:] == ["domains"]:
            return self.send(200, {"domains": [{"name": d} for d in STATE["domains"].get(parts[2], [])]})
        if parts == ["v7", "deployments"]:
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            project_id = query.get("projectId", [""])[0]
            target = query.get("target", [""])[0]
            items = [d for d in STATE["deployments"]
                     if d.get("projectId") == project_id and d.get("target") == target]
            return self.send(200, {"deployments": items, "pagination": {}})
        if len(parts) == 5 and parts[:2] == ["v1", "projects"] and parts[3:] == ["promote", "aliases"]:
            project_id = parts[2]
            promoted = any(p.get("projectId") == project_id for p in STATE["promotions"])
            aliases = ([{"alias": "wonderpath-quest.vercel.app", "id": "promote_alias_1", "status": "completed"}]
                       if promoted else [])
            return self.send(200, {"aliases": aliases, "pagination": {}})
        if len(parts) == 4 and parts[:2] == ["v2", "deployments"] and parts[3] == "aliases":
            dep_id = parts[2]
            aliases = [{"alias": a["alias"], "uid": a["uid"], "redirect": a["redirect"]}
                       for a in STATE["aliases_assigned"] if a.get("deploymentId") == dep_id]
            return self.send(200, {"aliases": aliases})
        if parts == ["v4", "aliases"]:
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            project_id = query.get("projectId", [""])[0]
            domain = query.get("domain", [""])[0]
            aliases = [a for a in STATE["aliases_assigned"]
                       if (not project_id or a.get("projectId") == project_id) and a.get("alias") == domain]
            return self.send(200, {"aliases": aliases, "pagination": {}})
        if len(parts) == 3 and parts[:2] == ["v4", "aliases"]:
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            project_id = query.get("projectId", [""])[0]
            domain = parts[2]
            matches = [a for a in STATE["aliases_assigned"]
                       if a.get("alias") == domain and (not project_id or a.get("projectId") == project_id)]
            return self.send(200, matches[-1]) if matches else self.send(404, {})
        if parts[:2] == ["v13", "deployments"]:
            STATE["deploy_polls"] += 1
            return self.send(200, {"id": parts[2], "readyState": "READY" if STATE["deploy_polls"] > 1 else "BUILDING"})
        self.send(404, {})

    def do_POST(self):
        STATE["auth"].add(self.headers.get("Authorization"))
        if not self.path.startswith("/management"):
            STATE["writes"].append(self.path)
        path = self.path.split("?")[0]
        b = self.body()
        if path == "/v11/projects":
            assert b["rootDirectory"] and b["framework"] is None and b["gitRepository"]["repo"] == "o/r", b
            if b["name"] in STATE["projects"]:
                return self.send(409, {"error": {"code": "conflict"}})
            pid = "prj_" + b["name"]
            STATE["projects"][b["name"]] = {"id": pid, "name": b["name"], "rootDirectory": b["rootDirectory"]}
            auto = b["name"] + ".vercel.app"
            if auto in STATE["global_domains"]:
                auto = b["name"] + "-owner.vercel.app"
            STATE["global_domains"].add(auto)
            STATE["domains"][pid] = [auto]
            return self.send(200, STATE["projects"][b["name"]])
        if len(path.strip("/").split("/")) == 5:
            parts = path.strip("/").split("/")
            if parts[:2] == ["v10", "projects"] and parts[3] == "promote":
                project_id, dep_id = parts[2], parts[4]
                deployment = next((d for d in STATE["deployments"] if d["uid"] == dep_id), None)
                if not deployment or deployment.get("projectId") != project_id:
                    return self.send(404, {})
                STATE["promotions"].append({"projectId": project_id, "deploymentId": dep_id})
                return self.send(202, {})
        if path == "/v13/deployments":
            assert "skipAutoDetectionConfirmation=1" in self.path
            assert "forceNew=1" in self.path
            assert b["target"] == "production" and b["gitSource"]["repoId"] == 42 and b["gitSource"]["sha"] == "abc"
            if b["name"] == "wonderpath-quest":
                assert b["projectSettings"] == {
                    "framework": "nextjs",
                    "rootDirectory": "wonderpath",
                    "buildCommand": "npm run build",
                    "installCommand": "npm ci",
                    "outputDirectory": None,
                    "commandForIgnoringBuildStep": None,
                }, b
            else:
                assert "projectSettings" not in b, b
            STATE["deployment_requests"].append(b)
            dep_id = "dpl_%d" % (len(STATE["deployments"]) + 1)
            STATE["deployments"].append({
                "uid": dep_id, "id": dep_id, "projectId": b["project"], "target": "production",
                "readyState": "READY", "readySubstate": "PROMOTED", "createdAt": len(STATE["deployments"]) + 1,
                "url": dep_id + ".vercel.app",
            })
            return self.send(200, {"id": dep_id, "readyState": "QUEUED"})
        if path.startswith("/v2/deployments/") and path.endswith("/aliases"):
            dep_id = path.split("/")[3]
            deployment = next((d for d in STATE["deployments"] if d["uid"] == dep_id), None)
            if not deployment:
                return self.send(404, {})
            alias_id = "alias_%d" % (len(STATE["aliases_assigned"]) + len(STATE["aliases_deleted"]) + 1)
            alias = {
                "deploymentId": dep_id,
                "projectId": deployment["projectId"],
                "alias": b["alias"],
                "uid": alias_id,
                "createdAt": 1786000000000 + len(STATE["aliases_assigned"]),
                "deployment": {"id": dep_id, "url": deployment["url"]},
                "redirect": None,
            }
            STATE["aliases_assigned"].append(alias)
            return self.send(200, {"alias": b["alias"], "uid": alias_id})
        if path.startswith("/v10/projects/") and path.endswith("/domains"):
            pid = path.split("/")[3]
            if b["name"] in STATE["global_domains"]:
                return self.send(409, {"error": {"code": "domain_taken"}})
            STATE["global_domains"].add(b["name"])
            STATE["domains"][pid].append(b["name"])
            return self.send(200, {"name": b["name"], "verified": True})
        if path == "/management/v1/counters":
            assert self.headers.get("Authorization") == "OAuth ytok"
            STATE["metrika"].append(b)
            return self.send(200, {"counter": {"id": 777}})
        self.send(404, {})

    def do_DELETE(self):
        STATE["auth"].add(self.headers.get("Authorization"))
        STATE["writes"].append(self.path)
        parts = self.path.split("?")[0].strip("/").split("/")
        if parts[:2] == ["v2", "aliases"] and len(parts) == 3:
            alias_id = parts[2]
            match = next((a for a in STATE["aliases_assigned"] if a.get("uid") == alias_id), None)
            if not match:
                return self.send(404, {})
            STATE["aliases_assigned"].remove(match)
            STATE["aliases_deleted"].append(match)
            return self.send(200, {"deleted": True})
        if parts[:2] == ["v9", "projects"] and len(parts) == 5 and parts[3] == "domains":
            project_id, domain = parts[2], parts[4]
            domains = STATE["domains"].get(project_id, [])
            if domain not in domains:
                return self.send(404, {})
            domains.remove(domain)
            STATE["global_domains"].discard(domain)
            return self.send(200, {"deleted": True})
        self.send(404, {})

    def do_PATCH(self):
        body = self.body()
        STATE["patched"].append(body)
        parts = self.path.split("?")[0].strip("/").split("/")
        if parts[:2] == ["v9", "projects"] and len(parts) == 3:
            project_id = parts[2]
            project = next((p for p in STATE["projects"].values() if p.get("id") == project_id), None)
            if project:
                project.update(body)
                return self.send(200, project)
        self.send(200, body)


def main():
    srv = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d" % srv.server_port
    tmp = tempfile.mkdtemp()
    try:
        os.makedirs(os.path.join(tmp, "pets-directory"))
        os.makedirs(os.path.join(tmp, "old"))
        os.makedirs(os.path.join(tmp, "busy"))
        os.makedirs(os.path.join(tmp, "wonderpath"))
        os.makedirs(os.path.join(tmp, "blocked"))
        json.dump({"site_url": "", "title": "PetPals"}, open(os.path.join(tmp, "pets-directory", "site.json"), "w"))
        json.dump({"site_url": "https://old.vercel.app", "vercel_project": "old"}, open(os.path.join(tmp, "old", "site.json"), "w"))
        json.dump({"site_url": "", "metrika_id": "5", "vercel_names": ["busy", "Busy Box"]}, open(os.path.join(tmp, "busy", "site.json"), "w"))
        json.dump({"site_url": "https://wonderpath-app.vercel.app", "vercel_names": ["wonder-path"], "vercel_project": "wonderpath"}, open(os.path.join(tmp, "wonderpath", "site.json"), "w"))
        json.dump({"site_url": "https://blocked-old.vercel.app", "vercel_names": ["taken"], "vercel_project": "blocked"}, open(os.path.join(tmp, "blocked", "site.json"), "w"))
        open(os.path.join(tmp, ".vercelignore"), "w").write("/old\n")
        out_file = os.path.join(tmp, "out.txt")
        env = dict(os.environ, REPO_ROOT=tmp, VERCEL_API=base, METRIKA_API=base, POLL_SECONDS="0",
                   VERCEL_TOKEN="vtok", YANDEX_METRIKA_TOKEN="ytok", GITHUB_REPOSITORY="o/r",
                   GITHUB_REPOSITORY_ID="42", GITHUB_SHA="abc", GITHUB_OUTPUT=out_file)
        r = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=env,
                           capture_output=True, text=True, timeout=60)
        print(r.stdout, r.stderr)
        assert r.returncode == 0, r.returncode

        pets = json.load(open(os.path.join(tmp, "pets-directory", "site.json")))
        # "pets.vercel.app" is taken globally -> project auto got pets-owner; script attaches pets-catalog.vercel.app
        assert pets["vercel_project"] == "pets", pets
        assert pets["site_url"] == "https://pets-catalog.vercel.app", pets
        assert pets["metrika_id"] == "777", pets
        assert STATE["metrika"][0] == {"counter": {"name": "PetPals", "site2": {"site": "pets-catalog.vercel.app"}}}

        busy = json.load(open(os.path.join(tmp, "busy", "site.json")))
        # project name "busy" belongs to another folder -> "busy-box"; busy-box.vercel.app is free
        assert busy["vercel_project"] == "busy-box", busy
        assert busy["site_url"] == "https://busy-box.vercel.app", busy
        assert busy["metrika_id"] == "5" and len(STATE["metrika"]) == 1

        old = json.load(open(os.path.join(tmp, "old", "site.json")))
        assert old == {"site_url": "https://old.vercel.app", "vercel_project": "old"}
        assert open(os.path.join(tmp, ".vercelignore")).read().splitlines() == ["/old", "/busy", "/pets-directory"]
        assert "published=busy pets-directory" in open(out_file).read()
        ignore_build_patch = {"commandForIgnoringBuildStep": "git diff --quiet HEAD^ HEAD -- ."}
        nextjs_patch = {
            "framework": "nextjs",
            "rootDirectory": "wonderpath",
            "buildCommand": "npm run build",
            "installCommand": "npm ci",
            "outputDirectory": None,
            "commandForIgnoringBuildStep": None,
        }
        assert ignore_build_patch in STATE["patched"], STATE["patched"]
        assert all(p in (ignore_build_patch, nextjs_patch) for p in STATE["patched"]), STATE["patched"]
        assert "Bearer vtok" in STATE["auth"]
        assert all("teamId=team_1" in u for u in STATE["writes"]), STATE["writes"]

        # second run is a no-op unless a published folder is explicitly selected
        r2 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=env,
                            capture_output=True, text=True, timeout=60)
        assert r2.returncode == 0 and "No new catalogs" in r2.stdout, r2.stdout

        # A probe temporarily attaches a free alias, releases it, and preserves existing domains.
        probe_env = dict(env, ONLY_FOLDER="wonderpath", PROBE_DOMAIN="wonderpath-quest")
        rp = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=probe_env,
                            capture_output=True, text=True, timeout=60)
        assert rp.returncode == 0 and "wonderpath-quest.vercel.app is available" in rp.stdout, rp.stdout + rp.stderr
        assert STATE["domains"]["prj_wonderpath"] == ["wonderpath-app.vercel.app"], STATE["domains"]
        assert "wonderpath-quest.vercel.app" not in STATE["global_domains"]
        wonderpath = json.load(open(os.path.join(tmp, "wonderpath", "site.json")))
        assert wonderpath["site_url"] == "https://wonderpath-app.vercel.app", wonderpath

        # A claimed alias is reported unavailable, with existing project domains preserved.
        taken_env = dict(env, ONLY_FOLDER="blocked", PROBE_DOMAIN="taken")
        rt = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=taken_env,
                            capture_output=True, text=True, timeout=60)
        assert rt.returncode == 0 and "taken.vercel.app is unavailable" in rt.stdout, rt.stdout + rt.stderr
        assert STATE["domains"]["prj_blocked"] == ["blocked-old.vercel.app"], STATE["domains"]

        # Creating a separate project deploys the same source but leaves the old project/config untouched.
        patches_before_new_project = len(STATE["patched"])
        requests_before_new_project = len(STATE["deployment_requests"])
        new_project_env = dict(env, ONLY_FOLDER="wonderpath", NEW_PROJECT_NAME="wonderpath-quest")
        rn = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=new_project_env,
                            capture_output=True, text=True, timeout=60)
        assert rn.returncode == 0, rn.stdout + rn.stderr
        assert STATE["patched"][patches_before_new_project:] == [nextjs_patch], STATE["patched"]
        new_project_request = STATE["deployment_requests"][requests_before_new_project]
        assert new_project_request["projectSettings"] == nextjs_patch, new_project_request
        assert STATE["projects"]["wonderpath-quest"]["rootDirectory"] == "wonderpath"
        assert STATE["projects"]["wonderpath-quest"]["commandForIgnoringBuildStep"] is None
        assert STATE["domains"]["prj_wonderpath-quest"] == ["wonderpath-quest.vercel.app"]
        assert STATE["domains"]["prj_wonderpath"] == ["wonderpath-app.vercel.app"], STATE["domains"]
        assert "new_project_url=https://wonderpath-quest.vercel.app" in open(out_file).read()
        wonderpath = json.load(open(os.path.join(tmp, "wonderpath", "site.json")))
        assert wonderpath["site_url"] == "https://wonderpath-app.vercel.app", wonderpath

        # Reusing the project preserves every domain and makes no domain/alias writes.
        project_count = len(STATE["projects"])
        STATE["domains"]["prj_wonderpath-quest"].append("keep-existing-alias.vercel.app")
        STATE["global_domains"].add("keep-existing-alias.vercel.app")
        domains_before_reuse = list(STATE["domains"]["prj_wonderpath-quest"])
        domain_writes_before_reuse = [write for write in STATE["writes"] if "/domains" in write]
        redeploy_env = dict(env, ONLY_FOLDER="wonderpath", NEW_PROJECT_NAME="wonderpath-quest")
        rr = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=redeploy_env,
                            capture_output=True, text=True, timeout=60)
        assert rr.returncode == 0 and "reusing the separate Vercel project" in rr.stdout, rr.stdout + rr.stderr
        assert len(STATE["projects"]) == project_count
        assert STATE["domains"]["prj_wonderpath-quest"] == domains_before_reuse
        assert [write for write in STATE["writes"] if "/domains" in write] == domain_writes_before_reuse

        # Alias assignment can target the latest ready production deployment without a new deployment.
        for deployment in STATE["deployments"]:
            if deployment.get("projectId") == "prj_wonderpath-quest":
                deployment["readySubstate"] = "READY"
        latest_separate_deployment = max(
            (d for d in STATE["deployments"] if d.get("projectId") == "prj_wonderpath-quest"),
            key=lambda d: d["createdAt"],
        )
        STATE["aliases_assigned"].append({
            "alias": "wonderpath-quest.vercel.app", "uid": "stale_alias",
            "projectId": "prj_wonderpath-quest", "deploymentId": latest_separate_deployment["uid"],
            "createdAt": 1786000000000, "deployment": {"id": latest_separate_deployment["uid"],
                                                        "url": latest_separate_deployment["url"]},
            "redirect": None,
        })
        assign_env = dict(env, ONLY_FOLDER="wonderpath", ASSIGN_PROJECT_NAME="wonderpath-quest")
        deployment_count = len(STATE["deployments"])
        promotion_count = len(STATE["promotions"])
        ra = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=assign_env,
                            capture_output=True, text=True, timeout=60)
        assert ra.returncode == 0 and "assigned wonderpath-quest.vercel.app" in ra.stdout, ra.stdout + ra.stderr
        assert "requested promotion of existing deployment" in ra.stdout, ra.stdout
        assert "promotion alias status for wonderpath-quest.vercel.app: completed" in ra.stdout, ra.stdout
        assert len(STATE["promotions"]) == promotion_count + 1
        assert "project domain record: project=prj_wonderpath-quest name=wonderpath-quest.vercel.app verified=True" in ra.stdout, ra.stdout
        assert "last promotion alias status: alias=wonderpath-quest.vercel.app status=completed id=promote_alias_1" in ra.stdout, ra.stdout
        assert "refreshing existing alias wonderpath-quest.vercel.app (uid=stale_alias" in ra.stdout, ra.stdout
        assert "deployment alias record: alias=wonderpath-quest.vercel.app uid=alias_2 redirect=None" in ra.stdout, ra.stdout
        assert "global alias record: uid=alias_2 project=prj_wonderpath-quest" in ra.stdout, ra.stdout
        assert "alias detail lookup: uid=alias_2 project=prj_wonderpath-quest" in ra.stdout, ra.stdout
        assert len(STATE["aliases_deleted"]) == 1 and STATE["aliases_deleted"][0]["uid"] == "stale_alias"
        assert len(STATE["deployments"]) == deployment_count
        assigned_alias = STATE["aliases_assigned"][-1]
        assert assigned_alias["alias"] == "wonderpath-quest.vercel.app"
        assert assigned_alias["projectId"] == "prj_wonderpath-quest"
        assert assigned_alias["deploymentId"] == "dpl_4"
        assert assigned_alias["deployment"]["url"] == "dpl_4.vercel.app"
        assert STATE["domains"]["prj_wonderpath"] == ["wonderpath-app.vercel.app"], STATE["domains"]

        # URL-only checks don't touch Vercel or deployment state.
        writes_before = len(STATE["writes"])
        verify_env = dict(env, VERIFY_URL="https://wonderpath-quest.vercel.app")
        rv = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=verify_env,
                            capture_output=True, text=True, timeout=60)
        assert rv.returncode == 0 and "HTTP verification requested" in rv.stdout, rv.stdout + rv.stderr
        assert len(STATE["writes"]) == writes_before
        assert "new_project_url=https://wonderpath-quest.vercel.app" in open(out_file).read()
        invalid_verify_env = dict(env, VERIFY_URL="https://example.com")
        rbad = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=invalid_verify_env,
                              capture_output=True, text=True, timeout=60)
        assert rbad.returncode == 1 and "must be the HTTPS origin" in (rbad.stdout + rbad.stderr)

        # A project name owned by a different source folder is never modified.
        wrong_root_env = dict(env, ONLY_FOLDER="wonderpath", NEW_PROJECT_NAME="blocked")
        patches_before = len(STATE["patched"])
        rw = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=wrong_root_env,
                            capture_output=True, text=True, timeout=60)
        assert rw.returncode == 1 and "different source folder" in (rw.stdout + rw.stderr), rw.stdout + rw.stderr
        assert len(STATE["patched"]) == patches_before
        assert STATE["domains"]["prj_blocked"] == ["blocked-old.vercel.app"]

        # Explicitly selected published folder: add the requested alias first, then remove the old one.
        alias_env = dict(env, ONLY_FOLDER="wonderpath")
        r6 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=alias_env,
                            capture_output=True, text=True, timeout=60)
        assert r6.returncode == 0, r6.stdout + r6.stderr
        wonderpath = json.load(open(os.path.join(tmp, "wonderpath", "site.json")))
        assert wonderpath["site_url"] == "https://wonder-path.vercel.app", wonderpath
        assert STATE["domains"]["prj_wonderpath"] == ["wonder-path.vercel.app"], STATE["domains"]
        assert "wonderpath-app.vercel.app" not in STATE["global_domains"]
        assert "published=wonderpath" in open(out_file).read()

        # If the requested alias is taken, keep the old domain and leave site.json unchanged.
        blocked_env = dict(env, ONLY_FOLDER="blocked")
        r7 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=blocked_env,
                            capture_output=True, text=True, timeout=60)
        assert r7.returncode == 1 and "existing project domains were kept" in (r7.stdout + r7.stderr), r7.stdout + r7.stderr
        blocked = json.load(open(os.path.join(tmp, "blocked", "site.json")))
        assert blocked["site_url"] == "https://blocked-old.vercel.app", blocked
        assert STATE["domains"]["prj_blocked"] == ["blocked-old.vercel.app"], STATE["domains"]

        # missing token with a new catalog -> clear error
        os.makedirs(os.path.join(tmp, "fresh"))
        json.dump({"site_url": ""}, open(os.path.join(tmp, "fresh", "site.json"), "w"))
        env3 = dict(env, VERCEL_TOKEN="")
        r3 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=env3,
                            capture_output=True, text=True, timeout=60)
        assert r3.returncode == 1 and "VERCEL_TOKEN is missing" in r3.stdout, r3.stdout
        # check-only mode creates nothing and reports both tokens
        r4 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=dict(env, CHECK_ONLY="true"),
                            capture_output=True, text=True, timeout=60)
        assert r4.returncode == 0 and "VERCEL_TOKEN: OK, scope=team_1" in r4.stdout and "YANDEX_METRIKA_TOKEN: OK" in r4.stdout, r4.stdout
        assert not os.path.exists(os.path.join(tmp, "fresh", "x")) and json.load(open(os.path.join(tmp, "fresh", "site.json"))) == {"site_url": ""}
        r5 = subprocess.run([sys.executable, os.path.join(HERE, "vercel_catalog.py")], env=dict(env, CHECK_ONLY="1", VERCEL_TOKEN=""),
                            capture_output=True, text=True, timeout=60)
        assert r5.returncode == 1 and "VERCEL_TOKEN: missing" in r5.stdout, r5.stdout
        print("OK: all checks passed")
    finally:
        srv.shutdown()
        shutil.rmtree(tmp)


if __name__ == "__main__":
    main()
