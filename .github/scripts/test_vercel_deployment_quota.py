"""Offline tests for the read-only Vercel deployment quota counter."""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "inspect_vercel_deployment_quota", os.path.join(HERE, "inspect_vercel_deployment_quota.py"))
quota = importlib.util.module_from_spec(spec)
spec.loader.exec_module(quota)


class FakeVercel:
    def __init__(self, pages):
        self.pages = list(pages)
        self.calls = []
        self.team_id = "team_test"

    def call(self, method, path, **query):
        self.calls.append((method, path, query))
        assert method == "GET"
        assert path == "/v6/deployments"
        if not self.pages:
            raise AssertionError("Unexpected extra page request")
        return self.pages.pop(0)


def deployment(uid, created):
    return {"uid": uid, "createdAt": created, "readyState": "READY"}


def main():
    now_ms = 2_000_000_000_000
    since_ms = now_ms - quota.WINDOW_MS
    cursor = now_ms - 60_000
    first = {
        "deployments": [deployment("dpl_a", now_ms - 1_000), deployment("dpl_b", now_ms - 2_000)],
        "pagination": {"next": cursor},
    }
    second = {
        "deployments": [
            deployment("dpl_b", now_ms - 2_000),  # duplicate at the pagination boundary
            deployment("dpl_c", cursor - 1_000),
            deployment("dpl_old", since_ms - 1),
        ],
        "pagination": {},
    }
    fake = FakeVercel([first, second])
    result = quota.count_recent_deployments(fake, now_ms)
    assert result["count"] == 3, result
    assert result["complete"] is True, result
    assert result["missingTimestamps"] == 0, result
    assert result["pagesRead"] == 2, result
    assert len(fake.calls) == 2 and all(call[0] == "GET" for call in fake.calls), fake.calls
    assert fake.calls[1][2]["until"] == str(cursor), fake.calls
    print("Vercel deployment quota pagination tests passed")


if __name__ == "__main__":
    main()
