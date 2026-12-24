# AGENTS.md

desktop.pink turns YAML, Markdown and media in `configs/` into a static website that looks like a retro desktop.
An optional admin panel edits the same files. It is a separate website with its own process, port and image.

## Read first

- [Announcements](#announcements) at the end of this file
- `README.md`: features and settings; "Development" has the map of the folders
- `MODULES.md`: before you change anything in `modules/`
- `admin/CONTRACT.md`: before you change anything in `admin/`. Routes, error codes, store, security rules.
  Section 4 (who builds what) describes the first build of the panel and is history

For the current state, look at `git status`, `git log --oneline -20` and the branches.

## Commands

Node.js 22.18 or newer.

```bash
npm ci
npm run dev           # website with live preview, uses the real configs/
npm run admin:try     # real panel with a throwaway copy of configs/, needs dist/ (npm run build)
npm run admin:ui      # only the interface of the panel, with invented answers
npm test              # all tests
node --test modules/snake/game.test.mjs   # one file
npx tsc --noEmit      # types, npm test does not check them
npm run build && npm run build:admin
```

Before you finish: `npm test` and `npx tsc --noEmit`. After changes to the interface, also run both builds and
look at the result in a browser, also at phone width. After changes to Docker, nginx or the separation of the
two websites, follow the checks in `.github/workflows/test.yml`.

## Rules that must not break

- **Separation:** the public website contains no code of the panel. In `modules/`, files for the panel are named
  `admin.*`, because only these are removed from the public image. `admin/ui/` imports nothing from `src/` except types
- **Imports:** windows of modules import only from `@kit`, `react` and their own folder; `admin.tsx` only from
  `@admin`, `react` and its own folder
- **Files:** in the admin server, only `store.mjs` touches `configs/`. `policy.mjs` decides which paths are allowed
- **Secrets:** keys are only in `.env`. The admin container never gets them, and the panel never calls `load()`
- **Private content:** names that start with `_` or `.` are never published
- **Mistakes:** after a mistake in `configs/`, the last working version stays online and the log names the place
- **CSP:** no inline scripts, no `data:` addresses. The public website also allows no `<style>` and no `blob:`
- **Included modules** need no special case in the generator or in `src/`

## Style

- ES modules, plain JavaScript (`.mjs`) in Node, TypeScript and React in the browser
- Two spaces, single quotes, few and useful comments in simple English
- No new dependencies without asking
- Every text in English and German. Generator and website: `generator/messages.mjs`. Modules: `strings` in
  `module.mjs`. Panel: `useTexts` next to the component
- Tests use `node:test`, next to the code as `*.test.mjs`. `buildSite` in `generator/testing.mjs` builds a small
  website for tests of modules
- Everything works by touch and on small screens

## Common tasks

- **New module:** `npm run new-module <name>` (`-- --api`, `-- --game`). This also changes `configs/site.yaml`.
  If it becomes part of the project, add it to `OWN` in `admin/test/modules.mjs` and to the table in the README
- **New setting:** `settings` in `module.mjs` has type and limits, `admin.mjs` only how it is shown
- **New route or page of the panel:** files in `admin/server/routes/` and `admin/ui/pages/*/page.tsx` are found
  automatically. Update `admin/CONTRACT.md` in the same change
- **Changed behavior:** update `README.md` or `MODULES.md` too

## Careful

- `configs/` is the content of the owner. Do not change it for tests: use `admin/test/configs/`, a temporary folder
  or `npm run admin:try`
- Never commit or print `.env`, `configs/_private/` or the contents of `admin-data/`
- `dist/`, `dist-admin/`, `out/` and `.dev/` are generated
- A pushed tag `v*` publishes both images. Commit, push and tag only when asked

## Keep this file up to date

If your change affects how other agents have to work, announce it here in the same commit:

- **Lasting changes** (commands, rules, structure, common tasks): correct the section above that they belong to
- **Temporary news** (unfinished work, a known problem, a migration, an interface that is about to change): add a
  line under "Announcements", and remove it when it no longer applies

Ordinary features and fixes need no announcement, the git history has them. Never write secrets or private data here.

## Announcements

Newest first, as `- 2026-12-31, area: what changed and what others have to do`.

None at the moment.
