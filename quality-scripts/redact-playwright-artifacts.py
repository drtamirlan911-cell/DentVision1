#!/usr/bin/env python3
"""Recursively redact authentication material from Playwright artifacts before CI upload."""
from __future__ import annotations

import argparse
import io
import re
import sys
import zipfile
from pathlib import Path

REDACTED = "[REDACTED]"
MAX_ZIP_DEPTH = 8

REDACTION_PATTERNS = [
    re.compile(r'((?:\\)?"(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword)(?:\\)?"\s*:\s*(?:\\)?")(?!\[REDACTED\])((?:\\.|[^"\\])*?)(\\?")', re.I),
    re.compile(r'("(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword)"\s*:\s*")(?!\[REDACTED\])[^"]*(")', re.I),
    re.compile(r'((?:^|[?&])(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword|access_token|refresh_token|id_token|api_key|apiKey|csrf_token|xsrf_token)=)(?!\[REDACTED\])[^&#\s,"\\]+', re.I),
    re.compile(r'("name"\s*:\s*"(?:authorization|proxy-authorization|cookie|set-cookie)"\s*,\s*"value"\s*:\s*")(?!\[REDACTED\])[^"]*(")', re.I),
    re.compile(r'("name"\s*:\s*"(?:accessToken|refreshToken|dv_csrf|x-csrf-token|x-xsrf-token)"\s*,\s*"value"\s*:\s*")(?!\[REDACTED\])[^"]*(")', re.I),
    re.compile(r'("(?:authorization|proxy-authorization|cookie|set-cookie)"\s*:\s*")(?!\[REDACTED\])[^"]*(")', re.I),
    re.compile(r'("(?:accessToken|refreshToken|dv_csrf|x-csrf-token|x-xsrf-token)"\s*:\s*")(?!\[REDACTED\])[^"]*(")', re.I),
    re.compile(r'((?:authorization|proxy-authorization)\s*:\s*bearer\s+)[A-Za-z0-9._~+/-]+=*', re.I),
    re.compile(r'((?:cookie|set-cookie)\s*:\s*)(?=[^\r\n]*(?:accessToken|refreshToken|dv_csrf)=)[^\r\n]+', re.I),
    re.compile(r'((?:x-csrf-token|x-xsrf-token)\s*:\s*)(?!\[REDACTED\])([A-Za-z0-9._~+/-]{16,}=*)(?=([\s,;]|$))', re.I),
    # Cookie pairs have no spaces around '='. This avoids changing source code
    # such as a spaced JavaScript assignment embedded in Playwright snapshots.
    re.compile(r'((?:accessToken|refreshToken|dv_csrf)=)[^;\s,"\\]+', re.I),
    re.compile(r'\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b'),
]

LEAK_PATTERNS = [
    re.compile(r'(?:\\)?"(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword)(?:\\)?"\s*:\s*(?:\\)?"(?!\[REDACTED\])(?:\\.|[^"\\])*?(?:\\)?"', re.I),
    re.compile(r'"(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword)"\s*:\s*"(?!\[REDACTED\])[^"\\]*(?:\\.[^"\\]*)*"', re.I),
    re.compile(r'(?:^|[?&])(?:password|currentPassword|newPassword|confirmPassword|passcode|oneTimePassword|access_token|refresh_token|id_token|api_key|apiKey)=(?!\[REDACTED\])[^&#\s,"\\]+', re.I),
    re.compile(r'"name"\s*:\s*"(?:authorization|proxy-authorization|cookie|set-cookie)"\s*,\s*"value"\s*:\s*"(?!\[REDACTED\])[^"\\]*(?:\\.[^"\\]*)*"', re.I),
    re.compile(r'"name"\s*:\s*"(?:accessToken|refreshToken|dv_csrf|x-csrf-token|x-xsrf-token)"\s*,\s*"value"\s*:\s*"(?!\[REDACTED\])[^"\\]*(?:\\.[^"\\]*)*"', re.I),
    re.compile(r'"(?:authorization|proxy-authorization|cookie|set-cookie)"\s*:\s*"(?!\[REDACTED\])[^"\\]*(?:\\.[^"\\]*)*"', re.I),
    re.compile(r'"(?:accessToken|refreshToken|dv_csrf|x-csrf-token|x-xsrf-token)"\s*:\s*"(?!\[REDACTED\])[^"\\]*(?:\\.[^"\\]*)*"', re.I),
    re.compile(r'(?:authorization|proxy-authorization)\s*:\s*bearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+/-]+=*', re.I),
    re.compile(r'(?:cookie|set-cookie)\s*:\s*(?!\[REDACTED\])(?=[^\r\n]*(?:accessToken|refreshToken|dv_csrf)=)[^\r\n]+', re.I),
    re.compile(r'\b(?:accessToken|refreshToken|dv_csrf)=(?!\[REDACTED\])[^;\s,"\\]+', re.I),
    re.compile(r'(?:x-csrf-token|x-xsrf-token)\s*:\s*(?!\[REDACTED\])[A-Za-z0-9._~+/-]{16,}=*(?=[\s,;]|$)', re.I),
    re.compile(r'\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b'),
]

TEXT_SUFFIXES = {
    ".json", ".network", ".trace", ".stacks", ".har", ".txt", ".md", ".html",
    ".js", ".css", ".xml", ".yaml", ".yml", ".log", ".webmanifest", ".svg",
}

stats = {"files": 0, "archives": 0, "redactions": 0}


def redact_text(text: str) -> str:
    def replacement(match: re.Match[str]) -> str:
        if match.lastindex is None:
            return REDACTED
        prefix = match.group(1)
        suffix = match.group(match.lastindex) if match.lastindex >= 2 else ""
        return prefix + REDACTED + suffix

    for pattern in REDACTION_PATTERNS:
        text, count = pattern.subn(replacement, text)
        stats["redactions"] += count
    return text


def sanitize_archive(data: bytes, depth: int = 0) -> bytes:
    if depth > MAX_ZIP_DEPTH:
        raise RuntimeError(f"nested ZIP depth exceeds {MAX_ZIP_DEPTH}")
    source = io.BytesIO(data)
    output = io.BytesIO()
    with zipfile.ZipFile(source, "r") as archive:
        with zipfile.ZipFile(output, "w", allowZip64=True) as rewritten:
            rewritten.comment = archive.comment
            for info in archive.infolist():
                member = archive.read(info.filename)
                if info.filename.lower().endswith(".zip"):
                    member = sanitize_archive(member, depth + 1)
                else:
                    member = sanitize_bytes(member, info.filename)
                rewritten.writestr(info, member)
    stats["archives"] += 1
    return output.getvalue()


def sanitize_bytes(data: bytes, name: str) -> bytes:
    if name.lower().endswith(".zip"):
        return sanitize_archive(data, 1)
    if Path(name).suffix.lower() not in TEXT_SUFFIXES:
        return data
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return data
    cleaned = redact_text(text)
    if cleaned != text:
        stats["files"] += 1
    return cleaned.encode("utf-8")


def scan_bytes(data: bytes, name: str, depth: int = 0) -> list[str]:
    if depth > MAX_ZIP_DEPTH:
        raise RuntimeError("nested ZIP scan depth exceeded")
    if name.lower().endswith(".zip"):
        findings: list[str] = []
        with zipfile.ZipFile(io.BytesIO(data), "r") as archive:
            for info in archive.infolist():
                findings.extend(scan_bytes(archive.read(info.filename), info.filename, depth + 1))
        return findings
    if Path(name).suffix.lower() not in TEXT_SUFFIXES:
        return []
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return []
    return [name for pattern in LEAK_PATTERNS if pattern.search(text)]


def sanitize_path(path: Path) -> None:
    if path.is_file():
        original = path.read_bytes()
        cleaned = sanitize_bytes(original, path.name)
        if cleaned != original:
            path.write_bytes(cleaned)
        return
    if not path.is_dir():
        return
    for file in path.rglob("*"):
        if file.is_file():
            original = file.read_bytes()
            cleaned = sanitize_bytes(original, file.name)
            if cleaned != original:
                file.write_bytes(cleaned)


def verify_path(path: Path) -> list[str]:
    if path.is_file():
        return scan_bytes(path.read_bytes(), path.name)
    if not path.is_dir():
        return []
    findings: list[str] = []
    for file in path.rglob("*"):
        if file.is_file():
            findings.extend(f"{file}: {entry}" for entry in scan_bytes(file.read_bytes(), file.name))
    return findings


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("paths", nargs="+", help="artifact directories or files to sanitize")
    args = parser.parse_args()
    paths = [Path(p) for p in args.paths]
    for path in paths:
        if not path.exists():
            print(f"[redact] skip missing path: {path}")
            continue
        sanitize_path(path)
    findings = []
    for path in paths:
        findings.extend(verify_path(path))
    if findings:
        print("[redact] ERROR: unredacted credential material remains:", file=sys.stderr)
        for finding in findings[:50]:
            print(f" - {finding}", file=sys.stderr)
        return 1
    print(
        "[redact] verified Playwright artifacts: "
        f"redacted_text_files={stats['files']} nested_archives_processed={stats['archives']} "
        f"credential_fields_redacted={stats['redactions']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
