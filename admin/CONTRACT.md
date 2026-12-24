# Admin panel: contracts

The panel is a second website with its own process, port and image. It shares only files with the public one:

| Path (container) | Admin | Public website |
|---|---|---|
| `configs/` (`/content`) | read and write | read-only |
| `admin-data/` (`/data`) | read and write: password hash, 2FA, history, trash | never mounted |
| site volume (`/site`) | read-only, for `status.json` | writes (`/dist`) |

The public image contains nothing from `admin/`, and the public bundle nothing from `modules/*/admin.*`.
The admin container never gets `.env` as its environment. It never calls `load()` of a module.

Code style: like the rest of the project. ES modules, plain JavaScript (`.mjs`) in Node, TypeScript in the browser, two
spaces, single quotes, few and useful comments in simple English, no new dependencies. Texts exist in English and German.
Tests use `node:test`, next to the code as `*.test.mjs`.

## 1. Server

`admin/server/main.mjs` puts everything together. `config` is:
`{ contentDir, dataDir, modulesDir, uiDir, statusFile, host, port, maxUpload, trustProxy }`.

### Errors (`errors.mjs`)

`throw new ApiError(status, code, message, details?)` becomes `{ "error": { "code", "message", "details" } }`.
The UI translates by `code`, `message` is English and never contains secrets or absolute paths. Unknown errors become
`500 internal` without details, the stack goes to the log.

Codes of the server itself: 400 `bad_request`, `bad_url`, `bad_json`; 401 `login`; 403 `bad_origin`, `change_password`;
404 `not_found`; 405 `method_not_allowed`; 408 `timeout`; 413 `too_large`; 415 `unsupported_type`.

### Routes

Every file `admin/server/routes/*.mjs` is found automatically and exports
`default (deps) => Route[] | Promise<Route[]>`, with `deps = { config, store, auth, log }`:

```js
{ method: 'GET', path: '/api/icons/:id', public: false, raw: false, async handler(ctx) { return {}; } }
```

`ctx = { req, res, params, query: URLSearchParams, body, lang: 'en' | 'de', session }`

- `body` is the parsed JSON (limit 5 MB, on public routes 8 KB and 10 s, must be `application/json`). Without a body it is `{}`.
  With `raw: true` it is not read, use `ctx.req` as a stream (`pipeline` or `for await`). Never call `req.destroy()`, otherwise the
  client gets no answer
- The return value is sent as JSON, `undefined` becomes 204. A handler that has answered through `ctx.res` returns `ctx.res`
- `lang` comes from the header `X-Lang`, otherwise `en`
- Routes need a full session, unless `public: true`. With `cookieOnly: true`, GET works without the header `X-Session-Key`.
  Only for images and media, which cannot send a header. A session that must change its password only reaches public
  routes, `/api/password` and `/api/logout`

### `http.mjs`: `createHttpServer({ config, routes, auth, log })` → `http.Server`

- Every method other than GET and HEAD: the host of `Origin` must be exactly the `Host` header (port included).
  Missing or `null` is rejected: 403 `bad_origin`. Cookies are shared between ports of a host, so SameSite is not enough
- At most 1000 connections at the same time
- Serves `uiDir`; other GET paths without `/api/` get `index.html`, with `__NONCE__` replaced for each answer
- Headers for everything: `Content-Security-Policy` (`default-src 'none'; script-src 'self'; style-src 'self' 'nonce-…';
  img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none';
  frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-Robots-Tag: noindex`.
  `Cache-Control: no-store` except for `/assets/`

### `auth.mjs`: `createAuth({ dataDir, trustProxy, log, now? })`

- `await auth.init()` returns the new random password if none exists yet, otherwise `null`. `main.mjs` prints it
- `await auth.resetPassword()` returns a new random password, turns 2FA off, ends all sessions. It is called from
  another process than the running server, which must notice the change
- `auth.routes`: the routes below. `await auth.session(req)` → session or `null`
- State is in `dataDir/auth.json` (mode 0600, written atomically). Password: scrypt with salt. Recovery codes: hashed.
  Session tokens and keys: only their hash is kept
- `dataDir/auth.reserve` (1 MB) is deleted when the disk is full, so that a login can still be written. If that is not
  enough: 507 `no_space`
- A session has two parts: the cookie and a random key. Other services on the same host receive the cookie, whatever their
  port is, but not the key. The interface keeps it in `localStorage` and sends it as `X-Session-Key` with every request
- Cookie `desktop_pink_admin`: `HttpOnly; SameSite=Strict; Path=/`, and `Secure` if the request came through HTTPS
  (`X-Forwarded-Proto: https`). Ends after 12 hours without use, at the latest after 7 days
- The printed password has no limit, because it cannot be guessed. So `reset-password` always lets the owner in
- Limits failed logins per address, and slows down all attempts together. The same limits apply to every route that
  checks a password or code. `X-Forwarded-For` counts only with `config.trustProxy`,
  and only its last address, so exactly one proxy is supported
- Cookie `desktop_pink_device` (`Path=/api/login`, one year, signed): a browser that was logged in before has its own limit, so
  that failed logins of others cannot keep the owner out. A new password makes it invalid
- TOTP: RFC 6238, SHA-1, 6 digits, 30 s, ±1 step, a code works only once

| Route | Body → answer |
|---|---|
| `GET /api/session` (public) | → `{ state: 'login' \| 'change-password' \| 'ok', secure: boolean, twoFactor?: boolean }` (`secure`: HTTPS or localhost; `twoFactor` only with a session) |
| `POST /api/login` (public) | `{ password, code? }` → session with `key`. 401 `wrong_password`, `code_required`, `wrong_code` (`code` may be a recovery code), 429 `too_many` with `details.retryAfter` in seconds |
| `POST /api/logout` | → 204 |
| `POST /api/password` | `{ current, next }` → session with a new `key`, ends other sessions. 400 `weak_password` (at least 12 characters, not the old one), 403 `wrong_password` |
| `GET /api/security` | → `{ twoFactor, recoveryCodesLeft, sessions: number }` |
| `POST /api/2fa/setup` | `{ password }` → `{ secret, uri }`, not active yet |
| `POST /api/2fa/enable` | `{ code }` → `{ recoveryCodes: string[] }` |
| `POST /api/2fa/disable` | `{ password, code }` → 204 |
| `POST /api/2fa/recovery` | `{ password, code }` → `{ recoveryCodes }` |
| `POST /api/sessions/end` | → 204, ends all other sessions |

Inside a session, wrong passwords and codes are 403, so that 401 always means "log in again".
Further codes there: 403 `code_required`, 409 `already_enabled`, `not_enabled`, `setup_expired`.

### `store.mjs`: `createStore({ contentDir, dataDir, maxUpload, log })`

The only code that touches `configs/`. Paths are relative to it and use `/`. Rejected with 400 `bad_path`: absolute
paths, `..`, empty parts, `\`, control characters, names that start with `_` or `.` or end with `~`, and every symlink on the way.
Methods with `{ internal: true }` also allow `_private/blocklist.txt` and `blog/posts/_template`-like names; routes never pass
this option on from a request.

| Method | |
|---|---|
| `await init()` | creates its folders, clear error if `contentDir` or `dataDir` is not writable, removes old temporary files |
| `readText(rel, opt)` | `{ text, version }` or `null`. `version` is a hash of the content |
| `writeText(rel, text, { version, internal })` | `version` is the one that was read, `null` for a new file. 409 `conflict` if it differs. Returns `{ version, change }` |
| `readYaml(rel)` | `{ values, version }` or `null`. 422 `yaml` with `details.line` if it cannot be read |
| `editYaml(rel, changes, { version })` | `changes: [{ path: (string \| number)[], value }]`, applied in order. `value: null` removes the key. Comments and order stay, colors get quotes, a list or map is replaced completely if `path` points to it but unchanged entries keep their comments where possible. Creates the file and missing maps. Returns `{ version, change, values }` |
| `editHeader(rel, changes, body, { version })` | the same for the header of a Markdown file, and its text (`undefined`: unchanged) |
| `list(rel)` | `[{ name, path, dir, size, mtime }]`, visible files of one folder, folders first. Missing folder: `[]` |
| `openRead(rel)` | `{ size, mtime, stream(start, end) }`, 404 `not_found` |
| `upload(rel, stream, { overwrite, limit })` | writes to `.upload-<random>` in the same folder and renames. 409 `exists`, 413 `too_large`. Creates folders. Returns `{ path, size, change }` |
| `mkdir(rel)`, `move(from, to, { top })`, `remove(rel, { top, internal })` | return `{ change }`. The folder of an icon only with `top: true`, otherwise 403 `protected`; `site.yaml` never. `move` never overwrites, `remove` moves to the trash. Files may be on another file system than `dataDir` |
| `history({ path? })` | `[{ id, path, time, kind: 'text' \| 'deleted', size, dir }]`, newest first |
| `readVersion(id)`, `restore(id)` | text of a version or `null`; `restore` keeps the current state as a version first, returns `{ path, change }` |
| `transaction(fn)` | runs several changes one after the other as one, with a single change id. No rollback: check everything first |

Every change writes a new random id to `configs/.changed` **after** the files, and returns it as `change`. All changes run
one after the other. New files have mode 0644 and folders 0755, because the public container reads them as another user.
Old versions: the last 30 of each text. Trash: 30 days. A file that an upload replaces goes to the trash too.
If nothing really changes, nothing is written and `change` is the last id (or `null`). A missing `version` is 400. Names that differ
only in case or Unicode form count as the same. `mtime` is in milliseconds. `contentDir` and `dataDir` must not contain each other.
Further codes: 400 `aborted`, 403 `protected`, `not_allowed`, 422 `encoding`, 500 `not_writable`, 507 `no_space`.
`readMarkdown(text)` of `yaml-edit.mjs` splits a Markdown file into `{ header, body }`.

### Files (`routes/files.mjs`)

Which paths are allowed is decided by `policy.mjs`: `await policy({ config, store }, rel)` → `null` or
`{ accept: string[] | null, write: boolean, limit?: number }`. `config.yaml` and `site.yaml` are never allowed here.

| Route | |
|---|---|
| `GET /api/files?path=` | `{ entries, upload: { accept, limit } \| null }`, `upload`: what can be added to this folder |
| `GET /api/thumb?path=` | small WebP version of a photo, everything else like `/api/file`. 413 `too_large` above 110 million pixels |
| `GET /api/file?path=` | the file, with ranges. Always with `Content-Security-Policy: sandbox; default-src 'none'`, a type from a fixed list, everything else as download |
| `PUT /api/file?path=&overwrite=1` | raw upload → `{ path, size, change }`. 415 `file_type` |
| `POST /api/files/mkdir` `{ path }`, `/api/files/move` `{ from, to }`, `/api/files/delete` `{ path }` | `{ change }` |
| `GET /api/history?path=`, `GET /api/history/:id`, `POST /api/history/:id/restore` | `{ entries }`, `{ text, current }` (`null` if it is no text; `current`: the text at this place now), `{ path, change }` |

### Status (`routes/status.mjs`)

The generator writes `<OUT_DIR>/status.json` atomically when a build starts and ends. nginx does not serve this folder:

```json
{ "change": "id from configs/.changed when the build started, or null", "state": "building | ok | error",
  "time": "2026-12-31T12:00:00.000Z", "summary": "11 windows, …", "problems": [], "warnings": [] }
```

With `building`, `summary`, `problems` and `warnings` are those of the previous build. The generator checks `configs/.changed`
with `fs.watchFile` every second, because events do not always arrive with Docker Desktop.
`GET /api/status` → the content, or `{ "state": "unknown" }`.

### Icons and website (`routes/site.mjs`)

| Route | |
|---|---|
| `GET /api/site` | `{ version, values, options: { presets, tokens, strings, icons: [{ id, label }] } }`, `values` is site.yaml as written |
| `PUT /api/site` | `{ changes, version }` → `{ version, values, change }`. 422 `invalid` with `details.problems: [{ path, message }]` |
| `GET /api/blocklist`, `PUT /api/blocklist` | `{ text, version, active }`; `{ text, version, active }` → the same with `change` |
| `GET /api/favicon`, `PUT /api/favicon?type=svg` (raw), `DELETE /api/favicon` | |
| `GET /api/favicon/image` | the image the website shows, also without an own file |
| `POST /api/theme` | `{ theme }` → `{ colors, warnings, problems }` for a theme that is not saved yet |
| `GET /api/icon?value=`, `GET /api/brands?q=` | `{ icon: IconValue \| null }`; `{ brands: [{ name, icon }], more }` |
| `GET /api/modules` | `{ modules: [{ name, label, icon, window, needs: FieldInfo[], problem? }] }`, `needs`: what must be asked for a new icon |
| `GET /api/icons` | `{ icons: [{ id, use, label, icon, state: 'shown' \| 'hidden' \| 'off', window, problem? }], version, missing? }` in the order of the desktop. `missing`: names in site.yaml without a folder |
| `PUT /api/desktop` | `{ desktop: string[], hidden: string[], version }` → `{ version, change }` |
| `POST /api/icons` | `{ id, use, label, settings? }` → `{ id, change }`. Creates everything that is needed so that the next build works |
| `DELETE /api/icons/:id` | `{ change }`. Removes it from all lists in site.yaml first. 409 `in_use` if the background image is in its folder |

### Modules (`routes/modules.mjs`)

| Route | |
|---|---|
| `GET /api/icons/:id` | `{ id, use, version, values, page, frame, label, icon, problems }`, `values` is config.yaml as written, `frame: { main, more }` the sections for everything outside of `settings` (paths from the top of the file), `problems` what is wrong in the saved file |
| `POST /api/icons/:id/page` | `{ values }` → `{ page }` for values that are not saved yet |
| `PUT /api/icons/:id` | `{ changes, version }` → the same as `GET` with `change`. 422 `invalid` like above, only for problems that this change causes |

Paths in `changes` and `problems` start at the top of the file: `['settings', 'intro']`. The paths of fields in `page` start below
`settings` (`problemsBelow` converts them). Values of the widget `image` are relative to the folder of the icon, those of `file` to
`folder`.

### Documents (`routes/documents.mjs`)

| Route | |
|---|---|
| `POST /api/preview` | `{ id, folder, text }` → `{ html }`, made with `renderMarkdown`. 422 `markdown` if it cannot be converted. Addresses of images point to `/api/file` |
| `GET /api/documents?id=&folder=` | `{ documents: [{ slug, path, header, folder: boolean, problem? }] }`, drafts too, `problem` if the header cannot be read |
| `GET /api/document?path=` | `{ header, body, version, values: { header, body } }`; texts without a header: `header: null` |
| `PUT /api/document` | `{ path, changes, body, version }` → `{ version, change, values }`. With `?path=` in the address, `changes` are those of `useDraft`: `['header', …]` and `['body']` |
| `POST /api/documents` | `{ id, folder, slug, header }` → `{ path, change }`, always as `slug/index.md` |
| `POST /api/documents/rename`, `/delete` | `{ path, slug, folder? }` → `{ path, change }` (`folder: true` turns `slug.md` into `slug/index.md`), `{ path }` → `{ change }` |

## 2. How a module describes its settings

1. **Nothing**: the form comes from `settings` in `module.mjs`
2. **`admin.mjs`**: how the settings are shown. Types and limits stay in `module.mjs`
3. **`admin.tsx`**: an own page

`admin.mjs` runs in Node, again after every change in the form:

```js
// ctx: { id, lang, settings (with defaults, not saved yet), strings, listFiles(folder) }
export default async ({ settings }) => ({
  description: { en: '…', de: '…' },
  sections: [{
    title: { en: 'Background music', de: 'Hintergrundmusik' },
    help: { en: '…', de: '…' },
    collapsed: false,
    fields: {
      'background.enabled': { label: { en: '…', de: '…' }, help: { en: '…', de: '…' } },
      'background.play': { widget: 'file', folder: 'files', show: settings.background.enabled },
      'items.*.name': { label: 'Name' },               // fields of list entries
    },
  }],
  files: [{ folder: 'files', title: '…', help: '…', accept: ['.mp3'], folders: true, view: 'list' }],  // or 'grid'
  documents: [{ folder: 'posts', title: '…', header: { title: { type: 'text', required: true } }, body: true }],
  texts: [{ file: 'content.md', title: '…' }],
});
```

- Every text is a string or `{ en, de }`
- Options of a field: `label`, `help`, `placeholder`, `show`, `widget`, `options: [{ value, label }]`, `step`, `unit`, `folder`
- Widgets: `input`, `textarea`, `markdown`, `number`, `slider`, `switch`, `select`, `radio`, `link`, `date`, `icon`, `image`,
  `file`, `color`, `tags`, `list`. Without one, the type decides
- `header` uses the types of `settings`
- Settings that `admin.mjs` does not mention appear in a last section "More". Unknown names or an error: the
  automatic form is used, and `page.notice` says why

New in `module.mjs`: every setting can have `label` and `help`, and there is the type `markdown` (becomes clean HTML,
to be shown with `Html`).

`page` is the finished description in the language of the request. Its types are in `admin/ui/types.ts`.

`admin.tsx`:

```tsx
import { type AdminProps, SchemaForm, Files } from '@admin';
export default function Admin({ id, values, page, change, save, saving, dirty, lang, api, toast }: AdminProps) { … }
```

It replaces the settings, files, documents and texts of the page. Name, icon and window stay. If it crashes, the normal
page is shown with a notice. Import only from `@admin`, `react` and the own folder.

## 3. Browser

`admin/ui/`, React, built into `dist-admin/`. No imports from `src/`, except types and `src/style.css` variables that are copied.

- **Pages**: every `admin/ui/pages/*/page.tsx` is found automatically and exports
  `default { path: 'site', label: { en, de }, group: 'main' | 'content' | 'system', order: number, icon: string, component }`.
  The address is `#/site`, and `#/icons/music` reaches the page `icons` as `rest: ['music']`. Props: `{ rest: string[] }`
- **Texts**: each folder keeps its own: `const t = useTexts({ en: { save: 'Save' }, de: { save: 'Speichern' } })`, then `t.save`
- **`@admin`** (`admin/ui/kit.tsx`) exports everything pages and modules may use: `api`, `ApiError`, `useApi`, `useTexts`, `useLang`,
  `toast`, `confirmDialog`, `useUnsaved`, `Panel`, `Button`, `Notice`, `Field`, `SchemaForm`, all widgets, `useDraft` with `SaveBar` (load, edit, save, 409, 422), and later `Files`,
  `MarkdownEditor`, `Documents`
- **`api`**: `api.get(path)`, `api.post(path, body)`, `api.put(path, body)`, `api.delete(path)`, `api.upload(path, file, { overwrite, onProgress, signal })`.
  Throws `ApiError { status, code, message, details }`. 401 shows the login without losing the page.
  An answer with `change` starts watching `/api/status` until this change is online or has failed, and shows the result
- **`SchemaForm`**: `{ sections, values, onChange(values), errors, fileRoot }`. It never drops values it does not know. `changesBetween(before, after)` makes the list for `PUT`
- Saving is always a button (also Ctrl/Cmd+S), never automatic. Leaving with unsaved changes asks first. After 409 the user
  chooses between loading the new version and overwriting. With several `SaveBar` on a page, the shortcut saves the part with the focus
- Style: retro look of the website with the colors of the preset `pink`. Class names start with the area (`form-`, `files-`, …).
  Works at 360 px width, by keyboard and by touch (44 px). No inline scripts, no `<style>` without the nonce from
  `<meta name="csp-nonce">`, no `data:` addresses
- `npm run admin:ui` starts Vite with the invented answers of `admin/mock.mjs`. With `ADMIN_API=http://localhost:8081` it uses a real server

## 4. Who builds what in wave 2

Everything here is there as a placeholder already, so nobody has to wait. Names, props and return values stay as they are.

| Agent | Owns |
|---|---|
| 5 Modules | `admin/server/modules/` (`describeIcon`), `admin/server/routes/modules.mjs`, `admin/server/policy.mjs`, `admin/ui/pages/icons/`, `modules/*/admin.*`, `label`/`help` in `modules/*/module.mjs`, `scripts/new-module.mjs`, `scripts/templates/`, `generator/new-module.test.mjs` |
| 6 Site | `admin/server/routes/site.mjs` and helpers in `admin/server/site/`, `admin/ui/pages/site/`, `pages/desktop/`, `pages/overview/`, `admin/ui/form/IconInput.tsx` |
| 7 Content | `admin/server/routes/documents.mjs`, `routes/files.mjs`, `admin/ui/editor/`, `admin/ui/files/`, `admin/ui/form/Markdown.tsx`, `FileInput`/`ImageInput` in `form/widgets.tsx`, `admin/ui/pages/history/` |

- Addresses: `#/desktop` is the list of icons, `#/icons/<id>` the page of one (`under: 'desktop'`, so not in the navigation),
  `#/icons/<id>/<folder>/<slug>` an open document
- Own styles are in a `.css` file next to the component that imports it. `admin/ui/style.css` is for everybody and is not changed
- `admin/mock.mjs` is not extended. Use the real server with a copy of `configs/`, see `npm run admin:try`
