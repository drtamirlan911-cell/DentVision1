# CI and Visual Agent recovery checkpoint — 2026-12-25

## Candidate and preservation state

- Canonical repository: `drtamirlan911-cell/DentVision1`.
- Working branch / PR: `audit/commercial-readiness-20261219` / [PR #372](https://github.com/drtamirlan911-cell/DentVision1/pull/372), still OPEN / DRAFT against `main`.
- Code HEAD before this checkpoint document: `923744c184835adefaa3b848e752328170858b96`.
- `main` was observed at `5c9196a2f6635fe1e293ed7e58d4a9430acba5d8`; this work did not write to `main`, rebase, merge, deploy or apply migrations.
- The PR candidate and `main` remain diverged (the last comparison reported 1,004 commits ahead and 9 behind). Do not merge or rebase by assumption; reconcile the nine `main` commits and file-level finance differences first.
- PR #355 remains merged. The preservation ref `backup/pr355-preserve-20261212` was re-read as `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. Do not rewrite or delete it.

## Exact evidence from the previous candidate

For SHA `6a85dbbedb2c77a4df8b45f50d38c6b1df3b698b`:

- Frontend lint, backend lint/TypeScript, build, lint-test, Quality Gate, RB-034 Context Diagnostic and Android CI completed successfully.
- The main CI E2E job was cancelled at its 180-minute job limit. It had already passed the core E2E, browser entry/auth, browser UX, mobile design and role/context design gates.
- Role/context design coverage took about 48 minutes. The Visual Agent ran for about 123 minutes and was cancelled; later business-owner and organization-owner lifecycle gates were skipped.
- The final artifact-redaction self-test passed, but the actual cleanup step failed closed because a Playwright `.network` file still matched credential patterns. The log reported only the artifact path, not credential values.
- This does not establish commercial or production readiness.

## Corrective implementation on the candidate branch

1. **Remove redundant viewport duplication in Visual Agent.**
   - The full Visual Agent route/action matrix now runs at desktop 1440 and tablet 820.
   - The phone viewport was removed from this specific deep inspection because dedicated mobile-design and role-design release gates already exercise phone widths (including mobile Chrome and mobile Safari projects).
   - Removed the now-dead mobile-only branches in the Visual Agent helper code.
   - This reduces the matrix from 49 roles × 3 viewports (147 role/viewport checks) to 49 roles × 2 viewports (98 checks). It does not remove the standalone mobile release gates.

2. **Close a credential-redaction gap.**
   - The API client in `src/utils/api.ts` attaches `x-csrf-token` to non-GET/HEAD/OPTIONS requests.
   - The Playwright artifact cleaner now redacts this credential in HAR header name/value pairs, JSON header maps, and token-shaped plain-text network header lines. The matching leak detector checks the same formats.
   - The regression fixture covers the header-array form, header-map form and plain-text `.network` form. The redaction remains fail-closed: an unmatched credential still blocks artifact publication.
   - The exact unmatched value from the previous CI artifact was not recovered or printed. Therefore the CSRF gap is a source-verified missing coverage area, not a claim that the old artifact's exact secret was proven to be this header.

## Current validation boundary

- The code changes were committed only to `audit/commercial-readiness-20261219`; they have not been merged.
- GitHub Actions was observed starting new checks for candidate SHA `923744c184835adefaa3b848e752328170858b96`; no pass is claimed for that SHA at this checkpoint.
- The next exact-HEAD acceptance must confirm: redaction self-test and actual artifact sanitizer both pass; desktop/tablet Visual Agent completes; mobile and role-design gates remain green; business-owner and organization-owner lifecycle gates execute; final visual evidence validation completes.
- If the Visual Agent still consumes the job budget, inspect per-role duration/failures and restructure the suite; do not simply raise the global timeout without evidence.
- Android APK/device acceptance remains excluded by user direction.

## Release decision

**NOT READY for commercial release.** RB-035 authorization/tenant/branch/session/mutation matrix, RB-041 database-level tenant isolation, RB-029 PHI/key lifecycle and backup/restore, RB-033 branch protection, RB-031 WebKit/CORS/WebSocket, sanitized staging/restore, Kazakhstan legal/EDS, official payments/Kaspi and fiscal reconciliation, DICOM/PACS/LIS, and full clinic/partner operational and financial acceptance remain open.

No production or staging data, PHI, credentials, live payment state or deployment configuration was accessed or changed during this checkpoint.
