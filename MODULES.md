# Modules

Every icon on the desktop is a module. The code is in `modules/<name>/`, the settings of a website are in
`configs/<name>/`. A new module needs no change anywhere else, and its settings appear in the admin panel by themselves.

```
modules/snake/                      configs/snake/
├── module.mjs   required           ├── config.yaml
├── view.tsx     the window         └── …            files the module reads
├── tray.tsx     in the taskbar
├── style.css    import it in view.tsx
├── admin.mjs    how the admin panel shows it
├── admin.tsx    own page in the admin panel
└── *.test.mjs   found by npm test
```

Start with `npm run new-module <name>` and `npm run dev`. Add `-- --api` or `-- --game` for a template that loads
data or draws on a canvas. Modules are trusted code with full access to the
page: only install modules from people you trust. After a change in `modules/`, build the image again
(`docker compose up -d --build`). Changes in `configs/` are live.

## config.yaml

The same for all modules. Every line is optional, but the file must not be empty (a comment is enough):

```yaml
use: text               # module, if the folder has another name
enabled: true           # false switches it off
label: About me         # below the icon
icon: ▣                 # character, brand name or image from configs/icons/
description: …          # for link previews
window: { title: ABOUT.TXT, width: 440, height: 330 }
settings: {}            # described by the module
strings: {}             # replaces texts of the module
```

## module.mjs

Runs in Node.js while the website is built, never in the browser.

```js
export default {
  icon: '◆',
  window: { title: 'DEMO.EXE', width: 440, height: 330, x: 200, y: 90 }, // all optional
  subWindow: { width: 700, height: 560, x: 260, y: 40 },                // size of sub-windows (routes)
  strings: { en: { label: 'Demo' }, de: { label: 'Demo' } },            // the same keys in both languages
  settings: { speed: { type: 'number', min: 1, max: 10, default: 5 } },
  connect: ['https://api.example.org'],  // hosts the browser may contact, also (settings) => [...]
  secrets: ['DEMO_TOKEN'],               // keys from .env for ctx.secret()
  refresh: 30,                           // build again after 30 minutes, also (settings) => minutes
  async load(ctx) {
    return { data: {} };
  },
};
```

**Setting types:** `text`, `number` (`min`, `max`), `bool`, `choice` (`options`), `link`, `icon`, `image` (file
in the config folder, becomes its address), `markdown` (becomes safe HTML, show it with `Html`), `date`, `list` (`of`), `map` (`fields`). Options for all:
`default`, `required`, `private` (never sent to the browser), `label` and `help` (for the [admin panel](#admin-panel)). Mistakes are reported with the exact place.
Images in a `markdown` setting are only published if `load` calls `ctx.publishFolder('')`.
Without a value and default, a setting is `null` (`list`: `[]`, `bool`: `false`, `map`: its defaults).

**`load(ctx)` returns**, all optional:

| Field | Meaning |
|---|---|
| `data` | JSON for the view. It is part of every page, so put large lists into a file with `ctx.write` |
| `fallback` | safe HTML for visitors without JavaScript and for search engines |
| `description` | for link previews |
| `link` | the icon opens this address instead of a window |
| `routes` | sub-windows with their own address: `{ path, title, windowTitle, description, image, type, fallback, data }`. `path` has only `a-z`, `0-9` and `-`. `data` is loaded when the window opens |
| `head`, `homeHead` | tags for all pages or the start page: `['link', { rel: 'me', href: '…' }]` |

**`ctx`:**

| | |
|---|---|
| `id`, `dir`, `settings`, `strings`, `lang`, `base`, `site` | `id` is the config folder, which is not always the name of the module |
| `url(rel)` | address of a file of this module |
| `readText(rel)` | text of a file in the config folder, or `null` |
| `listFiles(folder, { types: /\.mp3$/i })` | visible files in all subfolders: `{ rel, file, size, mtime }`. Names with `_` or `.` at the start are left out, other types are mentioned in the log |
| `readDocs(folder)` | Markdown files with a header, see `modules/blog` |
| `markdown(text, folder, label)`, `plainText(html)`, `shorten(text)` | Markdown becomes safe HTML. `label` is the file name for error messages |
| `markup.esc`, `markup.link(url, text)`, `markup.list([html])` | for `fallback` |
| `publish(file, to)` | publishes a file as `/<id>/<to>`, returns the address |
| `publishFolder(folder, to)` | the same for a folder with images and downloads |
| `write(to, content)` | publishes generated text or JSON, returns the address |
| `cached(parts, '.webp', async (tmpFile) => …)` | creates an expensive file only once, returns its path for `publish`. `parts` must contain everything that influences the result, for example path, `mtime`, `size` and a version |
| `fetch(url, { headers, minutes, as })` | API request while building. If it fails, the last good answer is used, or `null` |
| `secret(name)` | key from the environment, or `null`. Publishing stops if it would become public |
| `warn(text)`, `error(text)` | log. `error` keeps the last version online. Text or `{ en, de }` |

## view.tsx

```tsx
import { type ModuleProps } from '@kit';
import './style.css';

export default function Demo({ settings, data, strings, active }: ModuleProps<{ speed: number }, { … }>) {
  return <p>{strings.label}</p>;
}
```

| Prop | Meaning |
|---|---|
| `settings`, `data`, `strings`, `app`, `site` | see above |
| `route` | in a sub-window: `{ path, title, data }`, otherwise `null` |
| `active` | `false` if the window is minimized, in the background or the tab is hidden. Pause games then |
| `open('blog/my-post')`, `close()`, `toast('Saved')` | |
| `storage.get(key, fallback)`, `storage.set(key, value)` | remembered in the browser of the visitor |

`@kit` also has `Glyph`, `Html`, `external`, `onPlainClick`, `useFetch`, `FileBrowser`, `baseName`, `folderOf` and
`listFolder`. Import only from `@kit`, `react` and your own folder.

`tray.tsx` gets the same props and is always there, also without an open window (`active`: tab is visible).
Share its state with the window through a third file in the folder.

**Style:** use the variables of the theme (`--surface`, `--panel`, `--raised`, `--line`, `--text`, `--muted`,
`--soft`, `--accent`, `--accent-light`, `--accent-dark`, `--title-text`, `--hover`, `--bevel-light`,
`--bevel-dark`, `--font-display`) and the classes `btn`, `list`, `empty`, `statusline`. Start your own class names
with the name of the module. Windows are 260 pixels wide or more, and phones have no keyboard: everything must
work by touch. The Content Security Policy forbids inline scripts, `<style>`, `data:` and `blob:` addresses.
`style={{ … }}` in React is fine.

## Admin panel

Every module has a page in the admin panel. There are three levels, and the first one costs nothing.

**1. Only `module.mjs`.** The panel makes a form from `settings`. Give the fields names, as text or `{ en, de }`:

```js
settings: {
  speed: { type: 'number', min: 1, max: 10, default: 5, label: { en: 'Speed', de: 'Tempo' }, help: 'From 1 to 10' },
}
```

**2. `admin.mjs`** describes sections, uploads and texts. It runs in Node.js, again after every change in the form, so
fields can depend on each other. Types and limits stay in `module.mjs`.

```js
// ctx: id, lang, settings (with defaults, not saved yet), strings, listFiles(folder)
export default ({ settings }) => ({
  description: { en: 'Shows your trips.', de: 'Zeigt deine Reisen.' },
  sections: [{
    title: { en: 'Map', de: 'Karte' },
    fields: {
      'map.enabled': { label: { en: 'Show the map', de: 'Karte zeigen' } },
      'map.zoom': { widget: 'slider', step: 1, show: settings.map.enabled },
      'items.*.name': { label: 'Name' },            // field of the entries in a list
    },
  }],
  files: [{ folder: 'files', title: 'Photos', accept: ['.jpg', '.png'], view: 'grid' }],
  documents: [{ folder: 'trips', title: 'Trips', header: { title: { type: 'text', required: true } } }],
  texts: [{ file: 'content.md', title: 'Text' }],
});
```

| Field | Meaning |
|---|---|
| `sections` | `{ title, help, collapsed, fields }` |
| `files` | a folder for uploads: `{ folder, title, help, accept, folders, view }`, `view` is `'list'` or `'grid'`. `folders: false` forbids folders in it |
| `documents` | a folder with Markdown files for `ctx.readDocs`: `{ folder, title, header }`. `header` has the types of `settings` |
| `texts` | single Markdown files: `{ file, title }` |

Options of a field: `label`, `help`, `placeholder`, `show`, `widget`, `options: [{ value, label }]`, `step`, `unit`, `folder`.
Widgets: `input`, `textarea`, `markdown`, `number`, `slider`, `switch`, `select`, `radio`, `link`, `date`, `icon`, `image`, `file`
(from `folder`), `color`, `tags`, `list`. Without a widget, the type decides.

- Settings you do not mention appear under "More", so nothing gets lost
- After a mistake in `admin.mjs` the panel shows the form of level 1 and says what is wrong
- **The panel can only touch folders and files that are named here**, and pictures next to
  `config.yaml`. All other uploads need an entry in `files`
- `accept` helps to choose files, it is not a protection. Check files in `load`

**3. `admin.tsx`** is a page of your own, for example with a map. It replaces the settings, files and texts, while name, icon and
window stay:

```tsx
import { type AdminProps, Button, SchemaForm } from '@admin';

export default function Admin({ id, values, page, change, save, saving, dirty }: AdminProps) {
  return (
    <>
      <SchemaForm sections={page.sections} values={values} onChange={change} fileRoot={id} />
      <Button onClick={save} disabled={!dirty || saving}>Save</Button>
    </>
  );
}
```

The props also contain `lang`, `api` and `toast`. Import only from `@admin`, `react` and your own folder. `@admin` has the forms, the Markdown editor and the file manager, see
`admin/ui/kit.tsx`. Name all files that belong to the panel `admin.*`: only these are left out of the image of the public website.

`npm run admin:try` opens the panel with a copy of `configs/`. After a change in `modules/`, build the images again.

## Connecting an API

| | Browser: `useFetch` | Generator: `ctx.fetch` |
|---|---|---|
| Data is | live | as old as the last build, see `refresh` |
| Keys | impossible, everything is public | in `.env`, stay secret |
| The API must | allow other websites (CORS) | nothing |
| The API sees | the IP address of the visitor | only your server |
| Static hosting | works | only updated when you build |

```tsx
const repos = useFetch<Repo[]>('https://api.example.org/items', { minutes: 10 });
if (repos.status === 'loading') …
if (repos.status === 'error') … // repos.message, repos.code (HTTP status, if there was an answer), repos.reload()
```

List the host under `connect`. `npm run dev` does not enforce this list, only the container does. Answers of an API are foreign text: show them as normal React text, never with
`Html`, and check links with `/^https:\/\//`.

A module that stores something for all visitors (guest book, shared high scores) needs its own server. That is
not part of this project.
