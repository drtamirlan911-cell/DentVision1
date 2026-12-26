#!/usr/bin/env python3
"""Self-test recursive redaction of nested Playwright archives and plain reports."""
from __future__ import annotations

import importlib.util
import io
import json
import tempfile
import zipfile
from pathlib import Path

SCRIPT = Path(__file__).with_name("redact-playwright-artifacts.py")
SPEC = importlib.util.spec_from_file_location("playwright_redactor", SCRIPT)
assert SPEC and SPEC.loader
redactor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(redactor)

JWT = "eyJabcdefghijk.abcdefghijk.abcdefghijk"
ACCESS = "access-test-secret"
REFRESH = "refresh-test-secret"
CSRF = "csrf-test-secret"


def make_zip(entries: dict[str, bytes]) -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return data.getvalue()


def read_nested(path: Path, outer: str, member: str) -> str:
    with zipfile.ZipFile(path) as archive:
        inner_bytes = archive.read(outer)
    with zipfile.ZipFile(io.BytesIO(inner_bytes)) as archive:
        return archive.read(member).decode("utf-8")


def main() -> int:
    har = json.dumps({
        "headers": [
            {"name": "Authorization", "value": "Bearer " + JWT},
            {"name": "Cookie", "value": f"accessToken={ACCESS}; refreshToken={REFRESH}; dv_csrf={CSRF}"},
            {"name": "x-csrf-token", "value": CSRF},
        ],
        "cookies": [
            {"name": "accessToken", "value": ACCESS},
            {"name": "refreshToken", "value": REFRESH},
            {"name": "dv_csrf", "value": CSRF},
        ],
        "headersObject": {"authorization": "Bearer " + JWT, "refreshToken": REFRESH, "x-csrf-token": CSRF},
        "password": "E2E-password-not-for-prod-0000",
        "postData": {"text": json.dumps({"email": "owner-a@test.com", "password": "E2E-password-not-for-prod-0000"})},
    }).encode()
    source = b"const accessToken = tokenFromSession(); // authorization: this is source text\n"
    network_log = (f"Cookie: accessToken={ACCESS}; refreshToken={REFRESH}; dv_csrf={CSRF}\n"
                   "POST /api/auth/login?password=E2E-password-not-for-prod-0000 HTTP/1.1\n"
                   "email=owner-a%40test.com&password=E2E-password-not-for-prod-0000\n"
                   f"x-csrf-token: {CSRF}\n").encode()
    inner = make_zip({
        "0-trace.network": har + b"\n" + network_log,
        "resources/source.ts": source,
        "resources/token.txt": JWT.encode(),
    })
    outer = make_zip({"trace.zip": inner, "report.html": b"<html>safe</html>"})

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp) / "artifacts"
        root.mkdir()
        archive_path = root / "playwright-report.zip"
        archive_path.write_bytes(outer)
        source_path = root / "source-snapshot.txt"
        source_path.write_bytes(source)

        assert redactor.verify_path(root), 'test fixture must contain credentials before redaction'
        redactor.sanitize_path(root)
        assert redactor.verify_path(root) == []

        network = read_nested(archive_path, "trace.zip", "0-trace.network")
        embedded_source = read_nested(archive_path, "trace.zip", "resources/source.ts")
        embedded_jwt = read_nested(archive_path, "trace.zip", "resources/token.txt")
        assert JWT not in network and ACCESS not in network and REFRESH not in network and CSRF not in network
        assert "[REDACTED]" in network
        assert "E2E-password-not-for-prod-0000" not in network
        assert embedded_source == source.decode()
        assert embedded_jwt == "[REDACTED]"
        assert source_path.read_bytes() == source

        before = archive_path.read_bytes()
        redactor.sanitize_path(root)
        assert archive_path.read_bytes() == before
        assert redactor.verify_path(root) == []

    print("Playwright artifact redaction self-test passed (nested HAR/trace, cookies, JWT, source preservation, idempotency).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
