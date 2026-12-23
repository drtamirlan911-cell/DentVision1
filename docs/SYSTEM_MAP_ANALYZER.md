# System Map Analyzer — design, scope and safe interpretation

Date: 2026-12-21  
Repository: \`drtamirlan911-cell/DentVision1\`  
Working PR: #372

## Purpose

\`docs/SYSTEM_MAP.md\` is an architecture inventory generated from source code. It answers a limited set of static questions:

- Which Express routers are connected to the HTTP application entrypoint?
- Which route declarations are reachable through those router mounts, and what paths do their mount prefixes produce?
- Which route path shapes have a matching path literal or dynamic template in the web/Android source trees?
- Which router declarations were found in backend source but not reached from the static Express mount graph?
- Which source files under \`dentvision-backend/src/jobs\` are imported and which job-start functions are called directly from \`src/index.ts\`?
- How many Prisma models and compiled \`ROLE_PERMISSIONS\` keys are present?

The map is not an execution trace, access-control audit, endpoint traffic report, dependency vulnerability report, or proof that code is dead.

## Why the previous generator was misleading

The previous implementation used regular expressions and filename conventions rather than following the application graph.

1. It scanned only backend files named \`*.routes.ts\`. It therefore missed route declarations in compatibility files, barrel modules and files with other naming conventions.
2. It inferred router identity from filenames. A router exported as \`router\`, \`compatRouter\` or \`webhookGatewayRouter\` did not necessarily match the inferred filename suffix.
3. It inspected only direct \`app.use('/prefix', router)\` expressions in \`app.ts\`. It did not follow nested \`router.use('/prefix', childRouter)\` mounts.
4. It did not resolve named imports, default exports or re-export barrels. A mounted router exported from \`modules/ai-admin/index.ts\`, for example, could be invisible to the scanner.
5. It called source-string matches “consumers”. A path string is only evidence of a possible client path; it does not prove the code performs an HTTP request. Conversely, a dynamic path, an API client wrapper, a generated client, a webhook provider or another server can call an endpoint without leaving an equal literal in the scanned source.
6. It treated every file under \`src/jobs\` as a running job. File presence is not equivalent to scheduler registration or invocation.
7. It used “unique route handlers” for a count that was not a stable unique-declaration count. The previous report also undercounted mounted occurrences where routers were nested or exported through barrels.

These defects made the old unmatched-route count unsuitable for a dead-code decision.

## Current analysis pipeline

### 1. Source discovery

The analyzer walks production source files under \`dentvision-backend/src\`, excluding test directories, test/spec files, declaration files, generated build folders and dependencies.

It parses source with the TypeScript compiler API. The analyzer uses syntax trees rather than text regexes for module imports, exports, router construction, mounts and HTTP route declarations.

### 2. Module and router resolution

The resolver handles relative imports, the repository's common NodeNext source pattern where a TypeScript file imports a sibling using a \`.js\` specifier, and TypeScript path aliases declared in \`dentvision-backend/tsconfig.json\`. Namespace imports can be followed when a router is selected as a namespace property. Type-only imports and re-exports are excluded from the runtime router graph. It resolves:

- default imports and default exports;
- named imports and aliases;
- named re-exports;
- default re-exports;
- barrel modules that forward an export;
- local router aliases.

It starts at \`dentvision-backend/src/app.ts\`, follows static \`app.use(...)\` mounts, then follows nested \`router.use(...)\` mounts. Literal prefixes and simple string constants are resolved and combined with the child route path. Template-literal or typed-string prefixes that depend on runtime values are retained as dynamic mounts; all descendant route paths are marked dynamic instead of being incorrectly reported under \`/\`.

For example:

\`\`\`ts
app.use('/api', apiRouter);
apiRouter.use('/v1', v1Router);
v1Router.get('/health', handler);
\`\`\`

is recorded as the mounted path \`/api/v1/health\`.

### 3. HTTP route extraction

The AST parser records the supported Express HTTP methods:

\`get\`, \`post\`, \`put\`, \`patch\`, \`delete\`, \`options\`, \`head\` and \`all\`.

It also understands chained \`router.route('/path').get(...)\` declarations.

Two counts are deliberately separate:

- **Unique route declarations** deduplicate by source file, router variable, HTTP method and declared path.
- **Mounted route occurrences** count the same declaration again when a router is mounted at another prefix or exposed through another mounted path.

This distinction prevents a reused router from being mistaken for either a new handler or a missing endpoint.

### 4. Client API contract matching

The analyzer reads request call sites rather than collecting every string that happens to contain `/api`. It extracts the HTTP method and URL path from, and preserves each request's source file and line number so method mismatches can be traced to the exact callsite:

- web `apiRequest` and `apiRequestOptional` calls;
- direct `fetch`, method-style clients such as `api.get(...)`, and the supplier API wrapper;
- module-local `request(path, init)` helpers when the helper builds its URL from a `BASE` constant, such as the dental-lab and medical-lab API modules;
- Android Retrofit annotations such as `@GET`, `@POST`, `@PATCH` and `@DELETE`.

The local base-prefix resolver combines a module-local API prefix with relative request paths. Android Retrofit paths are normalized to the same `/api/...` route shape.

Query strings and URL fragments are removed before path comparison. Query-only interpolations do not create route segments, including conditional suffixes supplied through local variables. Dynamic placeholders are treated as wildcards only when they occupy an entire path segment; a static prefix with an unresolved suffix cannot match an unrelated literal endpoint. Server `:id` segments, client path templates and Retrofit `{id}` placeholders are treated as dynamic parameters.

HTTP methods are compared after path-shape analysis. When a URL has sibling handlers for multiple verbs, a client `DELETE` call is attributed to the `DELETE` handler rather than incorrectly marking its sibling `GET` handler as a method mismatch. For literal client paths, more-specific literal server routes take precedence over broad parameter routes.

The resulting statuses are:

- `STATIC_METHOD_MATCH`: a literal client path and HTTP method match the server route.
- `DYNAMIC_METHOD_MATCH`: the method matches and the compatible path contains a dynamic parameter/template.
- `PATH_METHOD_MISMATCH`: the path shape is used by the client with another HTTP method, and no sibling server route for that client method explains the request.
- `NO_CLIENT_CONTRACT_MATCH`: no compatible path/method request was found for this server route in scanned web or Android source.
- `DYNAMIC_SERVER_PATH`: the server path is computed or unsupported by the static route parser.

These findings do not prove that a UI route is reachable, authorization is correct or a request succeeds at runtime. A mismatch or missing client contract is a review candidate, not proof of dead code. External webhooks, partner integrations, generated clients and other server-to-server consumers remain possible.

### 5. Unmounted router candidates

The analyzer finds router declarations in backend source and checks whether they are reachable through the statically resolved Express mount graph.

A declaration is listed as an unmounted-router candidate only when it declares routes but was not reached from \`app.ts\`. Dynamic runtime registration, alternate entrypoints, worker-only routers or unsupported factory patterns can still exist. The list must be reviewed against all entrypoints and runtime behavior before deletion.

At the current generated snapshot, **zero unmounted router candidates** were detected. That is evidence that the analyzer found no orphan router declarations in the supported static graph; it does not prove that every source module is used.

### 6. Background-job inventory

The current table is intentionally scoped to source files under \`dentvision-backend/src/jobs\`. It shows direct imports and whether a function imported by \`src/index.ts\` is invoked there.

A status such as \`IMPORTED_BUT_NOT_STARTED_HERE\` means only that the file is not directly imported and invoked by the server entrypoint. It does not mean the file is unused or inactive. For example, \`aiEmployeeHeartbeat.ts\` is imported by \`recallAgent.ts\`, and \`runAiEmployeeHeartbeat()\` is called from the recall agent's scheduled tick. It is therefore active indirectly, not dead code.

The durable AI Admin message worker is a separate worker under \`modules/ai-admin\`, not a file in \`src/jobs\`; this table is not a complete inventory of every background worker in the repository.

### 7. Prisma and roles

Prisma model count is read from \`dentvision-backend/prisma/schema.prisma\`.

The role list is derived from the compiled \`ROLE_PERMISSIONS\` object. It includes compatibility aliases. It is not a complete list of all runtime roles, organization memberships, scoped IAM roles or permissions. \`SUPERADMIN\` has a separate wildcard permission check and is not represented as an ordinary \`ROLE_PERMISSIONS\` entry.

## Current generated snapshot

From the CI generator run associated with the PR #372 candidate before the latest documentation-only corrections:

| Metric | Generated value |
|---|---:|
| Mounted routers | 73 |
| Unique route declarations | 876 |
| Mounted route occurrences | 894 |
| Static client path matches | 373 |
| Dynamic/template client path matches | 363 |
| No static client path match | 158 |
| Dynamic/unsupported server paths | 0 |
| Prisma models | 192 |
| Compiled role keys in \`ROLE_PERMISSIONS\` | 12 |
| Unmounted router candidates | 0 |

The 894 mounted occurrences are not 894 unique implementations: some routers or route declarations are mounted under more than one prefix. The 876 unique-declaration count is the deduplicated source declaration count used by this analyzer.

### Notable corrections exposed by the new analyzer

- \`compatRouter\` now shows its inline and nested routes rather than zero.
- The router mounted at \`/api/partner/legal\` is resolved from the legal partner module despite the filename not following the old \`*.routes.ts\` convention.
- The AI Admin webhook router is found through its barrel export and is counted under \`/api/ai-admin/webhook\`.
- Nested partner-connection routes are included under \`/api/partner-network\`.
- \`/api/lab-orders\` exposes 70 route occurrences rather than the small subset reported by the old filename-based scanner.
- \`src/jobs/aiEmployeeHeartbeat.ts\` is shown as imported by \`recallAgent.ts\`, not as an unreferenced source file. Manual source inspection confirms the recall job calls it.

## CI integration

The CI workflow runs these steps in order:

1. \`npx tsx --test quality-scripts/system-map.test.ts\` — verifies barrel and namespace exports, tsconfig path aliases, nested/static/dynamic router mounts, template paths, direct startup wiring and “not proven dead” behavior.
2. \`npm run system-map --prefix dentvision-backend\` — generates \`docs/SYSTEM_MAP.md\`.
3. \`cat docs/SYSTEM_MAP.md\` — preserves the rendered report in the job log for reconciliation.
4. \`git diff --exit-code -- docs/SYSTEM_MAP.md\` — fails when the committed generated map is stale.

A source change that affects the map must therefore include the newly generated \`docs/SYSTEM_MAP.md\`.

## Safe dead-code removal policy

No route, router, background task, database model or business module is deleted merely because it has no static web/Android path or is not directly called by \`index.ts\`.

Before deleting a candidate, verify all of the following:

1. It is absent from the resolved static import/export and mount graphs, including barrel re-exports and nested routers.
2. It is not referenced by dynamic imports, worker entrypoints, scripts, test harnesses, migration code, command-line jobs or alternate server entrypoints.
3. It is not an external integration endpoint (webhook, OAuth callback, payment callback, public API, partner integration or generated-client contract).
4. It is not required by historical data, compatibility routes, mobile versions still in service or a migration/rollback path.
5. Its removal has a focused regression test and the full affected CI/E2E suite passes.

This PR removes the old scanner's regex/fallback logic and unused report fields from the analyzer. It does not delete application business endpoints based on the heuristic “no frontend path match”.


## Lexical request-path resolution

The client-contract resolver follows referenced `const` initializers in the nearest enclosing source/block scope. This matters for request wrappers that create a query suffix inside a function:

```ts
const suffix = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
return request(`/finance/ledger${suffix}`);
```

Query-only suffixes are flattened to the same route path; path-segment interpolations such as `/orders/${id}` remain dynamic. This avoids false "no client contract" findings for branch-scoped finance APIs without treating dynamic resource IDs as static routes.
