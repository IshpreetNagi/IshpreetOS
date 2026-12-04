# Testing and phase gate

The [handbook](planning/PROJECT_HANDBOOK.md#17-testing-and-quality-strategy) defines the quality policy. This document explains the commands and checks currently implemented.

## Local setup

Use Node 22 (at least 22.14; `.node-version` supplies the CI major) and the exact pnpm version in `package.json`. Install the pinned package manager if necessary:

```bash
npm install --global pnpm@11.11.0
pnpm install --frozen-lockfile
```

Copy the example environment file once. In PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Use `cp .env.example .env.local` on macOS/Linux. Do not overwrite an existing local configuration. `NEXT_PUBLIC_SITE_URL=http://localhost:3000` supports local production builds. Deployed builds need the intended public origin in Vercel's environment configuration.

Start the app with `pnpm dev`, then open [localhost:3000](http://localhost:3000). For a local production run, use `pnpm build` followed by `pnpm start`.

`pnpm dev` and `pnpm build` run content validation before starting Next.js. Both require valid `content/site.yaml` and `content/profile.md` and an existing `content/projects` directory. Every project entry and the full collection must pass validation. An empty project directory is allowed. Validation runs when the command starts. Rerun `pnpm content:validate` to check later content edits while the development server is running.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm lint` | ESLint for application, configuration, validation scripts, and tests |
| `pnpm typecheck` | Generate Next.js route types, then run strict TypeScript checks |
| `pnpm content:validate` | Check local Markdown frontmatter and YAML syntax, then validate site and profile content, individual project files, and the project collection |
| `pnpm test` | Run Vitest unit/component tests once |
| `pnpm test:watch` | Run Vitest while editing |
| `pnpm build` | Validate content and startup configuration, then build the production application |
| `pnpm check:all` | Run lint, type checks, content validation, unit tests, and production build in sequence |
| `pnpm test:e2e` | Run Playwright Chromium journeys |
| `pnpm test:all` | Run unit/component and browser tests |

`next typegen` avoids relying on stale or missing generated route types in a fresh checkout. Run type checking and building sequentially when validating the final gate because they both use `.next` output.

## Test placement and current coverage

- Unit and component tests live beside the module they verify.
- Shared setup belongs in `src/test`.
- Full browser journeys belong in `e2e`.
- `src/server/env/schema.test.ts` tests defaults, explicit production configuration, invalid URLs, and sanitized error output.
- `scripts/validate-content.test.ts` uses temporary fixture directories to exercise recursive validation and malformed Markdown/YAML.
- `src/server/content/profile.loader.test.ts` checks the profile file path, UTF-8 reading, returned data, and file-specific errors using a mocked file read and the real parser. It covers read failures, malformed or missing frontmatter, duplicate keys, missing required fields, and a rejection without an `Error` object. The server-only marker is mocked for Vitest.
- `src/server/content/project.loader.test.ts` uses mocked filesystem reads and the real parser and schemas to check file selection, filename-derived slugs, display order, and file and collection failures.
- `scripts/validate-content-contracts.test.ts` launches the real `tsx` contract command in temporary content directories. The success case checks site, profile, project file, and project collection messages and empty error output. Failure cases check exit code 1 and useful file or collection context.
- Profile command failures cover a missing file, malformed YAML, missing frontmatter, duplicate keys, a missing introduction, a blank body, and an unexpected field. Each starts with valid site content and checks the site-success output so that the failure is attributable to profile validation.
- Project command tests cover discovery of additional entries, mixed statuses, empty and missing directories, file selection, invalid frontmatter and filenames, and duplicate display orders across otherwise valid files.
- The existing page and Base UI button tests verify basic rendering. The home browser test verifies a visible main landmark, the project heading, and page metadata.

The validator's filesystem tests use Node; UI tests use jsdom. Later phases add reducer, geometry, routing, integration, and real-device coverage as their behavior is implemented. Do not replace meaningful invariant coverage with arbitrary project-wide percentages.

## Browser checks

Install Chromium once:

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

Playwright starts `pnpm dev` locally. With `CI=true`, it builds and starts the production app. Use the CI path when verifying production behavior locally; on PowerShell, set `$env:CI = 'true'` for that invocation and restore the prior value afterward. The production path needs `NEXT_PUBLIC_SITE_URL` through `.env.local` or the process environment.

CI installs Chromium and Linux browser dependencies. On browser failures it uploads the report and test results for seven days. Later tasks add browser engines and real-device checks according to the handbook.

## CI and preview readiness

`.github/workflows/ci.yml` runs on pull requests to `main`, pushes to `main`, and manual dispatch. Its checks are **Lint**, **TypeScript**, **Content validation**, **Tests**, and **Build**. **E2E Tests** runs after those checks succeed and tests a production server.

Each job installs from the frozen lockfile, reads Node 22 from `.node-version`, and uses the package manager pinned in `package.json`. The workflow has read-only repository permissions and a public example site origin; external credentials are not required.

After the first successful remote run, require these checks in GitHub's rules for `main`. Enable Vercel's Git integration, previews for pull requests, and production deployment from `main`. These are remote account settings; the repository files make the project ready but do not configure the accounts.

## Phase completion

Before moving to dependent work:

1. The current task's acceptance criteria are met.
2. `pnpm check:all` passes, plus browser journeys relevant to the change.
3. CI passes on the branch's pull request.
4. Required device checks pass; P0 has no window/touch behavior yet.
5. Documentation matches the implemented behavior.
6. No abandoned dependency or unresolved critical/high-severity defect remains.

Use short-lived branches with tests and documentation in the same PR. Mark a Notion task In progress when work starts, and Done only after the acceptance criteria are verified. Local results do not prove that remote CI or Vercel previews have passed.
