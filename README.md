<div align="center">

# desktop.pink

**Your personal website as a retro desktop.**
Draggable windows, a start menu and an animated pixel night sky.
You write YAML and Markdown, the rest happens by itself.

[![Test](https://github.com/anni-anastasia/desktop.pink/actions/workflows/test.yml/badge.svg)](https://github.com/anni-anastasia/desktop.pink/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-ff00e1)](LICENSE)
![No tracking](https://img.shields.io/badge/tracking-none-9700e8)

![Moving a window, opening the start menu and reading a blog post](docs/demo.gif)

[Quick start](#quick-start) · [Your content](#your-content) · [Settings](#settings) · [Themes](#themes) · [Going online](#going-online) · [Troubleshooting](#troubleshooting)

</div>

---

## Contents

- [What you get](#what-you-get)
- [Gallery](#gallery)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Your content](#your-content)
  - [Links](#links-socialsyaml)
  - [Projects](#projects-projectsyaml)
  - [Windows](#windows-pages)
  - [Blog](#blog-blog)
  - [Icons](#icons)
  - [What Markdown can do](#what-markdown-can-do)
- [Settings](#settings)
  - [Desktop and start menu](#desktop-and-start-menu)
  - [Background](#background)
  - [Language and texts](#language-and-texts)
  - [Blocklist](#blocklist)
- [Themes](#themes)
- [Going online](#going-online)
- [Static hosting](#static-hosting)
- [Update and backup](#update-and-backup)
- [Troubleshooting](#troubleshooting)
- [Privacy and security](#privacy-and-security)
- [Questions](#questions)
- [Development](#development)
- [License](#license)

## What you get

| | |
|---|---|
| 📝 **No programming** | Links, projects, windows and posts are plain text files |
| ⚡ **Live** | Save a file, and the website is updated a moment later |
| 🛟 **Hard to break** | After a mistake the last working version stays online, and the log names file and line |
| 🎨 **Yours** | Four themes, every color adjustable, own windows, own icons, own wallpaper |
| 🌌 **Animated sky** | Twinkling stars and shooting stars, drawn by the browser, without a video file |
| 📱 **Phones** | Windows become full-screen apps, and the back button closes them |
| 🔗 **Linkable** | Every window and every post has its own address and link preview |
| 📰 **Blog** | Drafts, tags, images and an RSS feed |
| 🔒 **Private** | No tracking, no cookies, no fonts or scripts from other servers |
| 🌍 **Languages** | English and German included, all texts can be replaced |

## Gallery

| `pink` | `classic` |
|---|---|
| ![Theme pink](docs/pink.png) | ![Theme classic](docs/classic.png) |
| **`amber`** | **`mint`** |
| ![Theme amber](docs/amber.png) | ![Theme mint](docs/mint.png) |

<details>
<summary><b>On a phone</b></summary>
<br>
<img src="docs/phone.png" alt="An open window and the desktop on a phone" width="520">
</details>

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
git clone https://github.com/anni-anastasia/desktop.pink
cd desktop.pink
cp -r starter my-desktop        # your own copy, ignored by git
cd my-desktop
docker compose up -d --build
```

Open **http://localhost:8080**. That is your desktop.

Now change something: open `content/site.yaml`, replace `theme: pink` with `theme: classic`, save the
file and reload the page.

**Did it work?** The log tells you:

```bash
docker compose logs --tail 20
```

```
ONLINE    5 windows, 1 posts, 2 projects, 3 links, blocklist: 0 terms
```

Is port 8080 already in use? Start it with another one: `PORT=9000 docker compose up -d`. To keep the
port permanently, write `PORT=9000` into a file named `.env` next to `docker-compose.yml`.

**Your first steps**

1. `content/site.yaml`: set `title`, `url` and `description`
2. `content/pages/about.md`: introduce yourself
3. `content/socials.yaml` and `content/projects.yaml`: replace the examples
4. Delete `content/blog/hello-world` or write your own post

## How it works

```mermaid
flowchart LR
    A["content/<br>YAML, Markdown, images"] -->|save| B[Generator]
    B --> C{Everything<br>correct?}
    C -->|yes| D[New version goes online]
    C -->|no| E["Old version stays online,<br>log explains the mistake"]
    D --> F[Web server]
    E --> F
    F --> G[Visitors]
```

The result is a static website: there is no database, no login and nothing that runs code for visitors.
Generator and web server share one container.

## Your content

```
content/
├── site.yaml          title, theme, background, desktop icons
├── socials.yaml       your links
├── projects.yaml      your projects
├── pages/             your own windows, one Markdown file each
│   └── about.md
├── blog/              your posts
│   ├── hello-world/
│   │   └── index.md
│   └── _template/     copy this for a new post
├── icons/             your own icon images (optional)
├── favicon.svg        your own browser icon, also .png or .ico (optional)
└── _private/          never published
```

> [!IMPORTANT]
> Files and folders that start with `_` or `.` are never published. Everything else in a post or
> window folder can become public.

### Links (`socials.yaml`)

```yaml
- name: Mastodon
  url: https://mastodon.example/@you
  label: "@you@mastodon.example"
  icon: mastodon

- name: Mail
  url: mailto:you@example.org
  icon: mail
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | name of the service |
| `url` | yes | `https:`, `http:`, `mailto:`, `tel:`, `matrix:`, `xmpp:` or a path like `/blog` |
| `label` | | text to show, otherwise the address |
| `icon` | | see [Icons](#icons) |

The start page marks these links with `rel="me"`. If you add your website to your Mastodon profile,
Mastodon can show the link as verified.

### Projects (`projects.yaml`)

```yaml
- name: My first project
  url: https://example.org
  description: One sentence about what it does.
  tags: [web, hobby]
```

Only `name` is required. `icon` works here too.

### Windows (`pages/`)

Every file in `pages/` is a window. Create `content/pages/music.md`:

```markdown
---
title: Music
icon: ♫
---
What I am listening to right now.
```

Then add `music` to the list `desktop` in `site.yaml`. The window has its own address: `/music`.

| Header field | Required | Meaning |
|---|---|---|
| `title` | yes | name below the icon |
| `window_title` | | text in the title bar, otherwise `MUSIC.TXT` |
| `icon` | | see [Icons](#icons) |
| `width`, `height` | | size at first opening in pixels, 440 × 330 by default |
| `description` | | text for link previews, otherwise the beginning of the text |
| `draft` | | `true` hides the window |

For a window with images, create a folder: `pages/music/index.md`, with the images next to it.

### Blog (`blog/`)

```bash
cp -r content/blog/_template content/blog/my-post
```

```markdown
---
title: My post
date: 2026-12-31
tags: [homelab]
draft: false
---
Text with an image: ![Description](image.png)
```

The folder name becomes the address: `/blog/my-post`. Allowed are `a-z`, `0-9` and single hyphens.
Without images, a single file `blog/my-post.md` is enough.

| Header field | Required | Meaning |
|---|---|---|
| `title` | yes | |
| `date` | yes | format `2026-12-31`, newest posts come first |
| `tags` | | list of words |
| `draft` | | `true` hides the post and its images completely |
| `description` | | text for the list and link previews, otherwise the beginning of the text |
| `cover` | | image for link previews, for example `image.png` |

> [!NOTE]
> A date in the future does not delay a post. Use `draft: true` until it should appear.

The RSS feed is at `/rss.xml`.

### Icons

| You write | You get |
|---|---|
| `icon: ♫` or `icon: 🎧` | this character |
| `icon: github` | a brand icon, names from [simpleicons.org](https://simpleicons.org) in lower case |
| `icon: mail` | an envelope |
| `icon: cat.png` | your image `content/icons/cat.png` |

### What Markdown can do

Headings, **bold**, *italic*, ~~strikethrough~~, links, lists, checklists, tables, quotes, code and
images. In addition, a safe selection of HTML works, for example:

```html
<details><summary>Spoiler</summary>Hidden text</details>
<video src="clip.mp4"></video>
<audio src="song.mp3"></audio>
```

Scripts, event handlers, styles and embedded pages (`iframe`) are removed.

These file types are published next to a post or window: `png` `jpg` `webp` `gif` `avif` `svg` `mp4`
`webm` `mp3` `ogg` `pdf` `txt` `zip`. The log mentions files of other types.

## Settings

Everything is in `content/site.yaml`. Only `title` and `url` are required.

```yaml
title: my desktop
url: https://example.org
lang: en
description: My desktop on the internet.
theme: pink
background: stars
desktop: [about, projects, blog, socials]
start_windows: [about, projects]
```

| Setting | Default | Meaning |
|---|---|---|
| `title` | | browser tab, start menu, link previews |
| `url` | | public address. A path is possible: `https://example.org/me` |
| `lang` | `en` | `en` or `de`, see [Language and texts](#language-and-texts) |
| `description` | | text for search engines and link previews |
| `theme` | `pink` | see [Themes](#themes) |
| `background` | `stars` | see [Background](#background) |
| `desktop` | everything | icons and their order |
| `start_windows` | first window | open windows at the start. The first one is on top, phones open only this one. `[]` starts with an empty desktop |
| `dont_click` | one answer | answer of the start menu entry "Do not click". A list gives random answers, `false` removes the entry |
| `strings` | | replaces texts of the interface |
| `blocklist` | off | see [Blocklist](#blocklist) |

### Desktop and start menu

```yaml
desktop:
  - about                        # pages/about.md
  - id: projects                 # change label, window title or icon
    label: My work
    title: WORK.EXE
    icon: 🛠
  - blog
  - socials
  - link: https://example.net    # opens another website
    label: Friends
    icon: ♥
```

`projects`, `socials` and `blog` are built in. All other names are files in `pages/`.

### Background

**Night sky**

```yaml
background:
  type: stars
  density: 1            # number of stars, 0 to 4
  speed: 1              # 0 to 10, 0 = stars only twinkle
  pixel_size: 3         # 2 to 12
  shooting_stars: true
```

The colors follow your theme. The sky pauses on phones while a window covers it, and stands still for
visitors who prefer reduced motion.

**Your own image**

```yaml
background:
  type: image
  image: wallpaper.png  # in content/
  tile: false           # true repeats small patterns
```

**Plain color**

```yaml
background: color       # uses the theme color "desktop"
```

### Language and texts

`lang` sets the language of the interface, dates and log messages. You can replace single texts, and
that way also use another language:

```yaml
lang: fr
strings:
  start: DÉMARRER
  projects: Projets
  close: Fermer
```

<details>
<summary><b>All texts</b></summary>

| Name | English text |
|---|---|
| `start` | START |
| `start_menu` | Start menu |
| `projects` | Projects |
| `socials` | Links |
| `blog` | Blog |
| `minimize` | Minimize |
| `maximize` | Maximize |
| `restore` | Restore |
| `close` | Close |
| `loading` | Loading … |
| `post_failed` | This post could not be loaded. |
| `no_projects` | No projects yet. |
| `no_links` | No links yet. |
| `empty_folder` | This folder is empty. |
| `file` | file |
| `files` | files |
| `all_posts` | All posts |
| `error_title` | ERROR |
| `not_found` | 404: File not found. |
| `not_found_text` | This path does not exist or was moved: |
| `back` | Back to the desktop |
| `dont_click` | Do not click |
| `dont_click_answer` | You clicked. This will have consequences. |

</details>

Log messages are available in English and German. `LOG_LANG` sets them independently of the website, see
[Going online](#going-online).

### Blocklist

Is there a topic, a name or an address that must never appear on your website? Write it into
`content/_private/blocklist.txt`, one term per line, and activate the file in `site.yaml`:

```yaml
blocklist: _private/blocklist.txt
```

If a term appears anywhere, nothing is published, and the log shows where it was found. Parts of words,
file names and hidden characters count too. The contents of images, videos and PDFs are not checked.

If the setting is active but the file is missing, nothing is published either. The list itself is never
published. Keep in mind that it is a normal file: do not upload it to a public repository.

## Themes

```yaml
theme: mint
```

Start with a preset and change what you like:

```yaml
theme:
  preset: pink
  accent: "#ff8800"     # the quotes are required
  accent_dark: "#a04000"
```

<details>
<summary><b>All colors</b></summary>

| Name | Used for |
|---|---|
| `desktop` | background of the desktop |
| `surface` | inside of windows |
| `panel` | window frames, taskbar, start menu |
| `raised` | buttons, inactive title bars |
| `bevel_light`, `bevel_dark` | light and dark edges of the 3D effect |
| `line` | borders inside windows |
| `text`, `muted` | text, secondary text |
| `soft` | dates and tags |
| `accent`, `accent_light` | links and icons, and their highlight |
| `accent_dark` | selection and hover |
| `title_text` | text in title bars |
| `titlebar_1`, `titlebar_2` | gradient of the active title bar, by default `accent` and `accent_dark` |
| `star_1`, `star_2`, `star_3` | stars and nebula, by default `soft`, `accent` and `accent_dark` |

</details>

The log warns you if a combination of colors is hard to read.

You made a theme that others might like? Add it to `PRESETS` in
[`generator/theme.mjs`](generator/theme.mjs) and open a pull request.

## Going online

You need a domain and a reverse proxy that takes care of HTTPS. With [Caddy](https://caddyserver.com) this
is the whole configuration:

```
example.org {
    reverse_proxy localhost:8080
}
```

With Nginx Proxy Manager, create a proxy host that points to port 8080 of your server and request a
certificate. Traefik and others work too. The container needs no special headers or WebSockets.

If the proxy runs on the same machine, make the port reachable only from there:

```yaml
    ports:
      - "127.0.0.1:${PORT:-8080}:8080"
```

Set `url` in `site.yaml` to the public address, otherwise link previews and RSS point to the wrong place.

> [!WARNING]
> From now on, every saved change is public a moment later. Use `draft: true` for unfinished texts.

<details>
<summary><b>Options of the container</b></summary>

Set them under `environment` in `docker-compose.yml`.

| Variable | Default | Meaning |
|---|---|---|
| `WATCH_POLLING` | `false` | `true` checks files regularly, if changes are not noticed |
| `LOG_LANG` | like `lang` | `en` or `de` |

The container runs without root rights and with a read-only file system. It only needs read access to
`content/`.

</details>

## Static hosting

No server? Build the website once and upload the result, for example to GitHub Pages, Cloudflare Pages,
Netlify or any web space.

```bash
# in my-desktop/
mkdir -p out
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD/content:/content:ro" -v "$PWD/out:/out" \
  desktop.pink:local build --out /out
```

The finished website is in `out/`. Without Docker, use Node.js 22 or newer in the main folder:

```bash
npm ci && npm run build
node generator/cli.mjs build --content my-desktop/content --out out
```

- If the website is not at the top level of the domain, include the path in `url`:
  `https://you.github.io/my-site`
- Run the command again after every change
- Security headers come from the web server in the container. On other hosts you have to set them yourself

## Update and backup

**Update:** your folder `my-desktop` stays untouched.

```bash
cd desktop.pink
git pull
cd my-desktop
docker compose up -d --build
```

**Backup:** the folder `content/` is everything. The rest can be created again at any time.

## Troubleshooting

First look at the log: `docker compose logs --tail 20`. A mistake looks like this:

```
ERROR     socials.yaml, line 12: All sequence items must start at the same column
ERROR     Hint: check the spaces at the start of this line. Entries of the same list must start exactly below each other.
ERROR     NOT PUBLISHED. The last working version stays online.
```

The most common mistake is one space too many or too few:

```yaml
- name: Mastodon
  url: https://mastodon.example/@you

 - name: GitHub       # wrong: one space before the "-"
   url: https://github.com/you
```

| Problem | Solution |
|---|---|
| Changes do not appear, and the log shows nothing new | Set `WATCH_POLLING: "true"` in `docker-compose.yml` and run `docker compose up -d`. Often needed with Docker Desktop on Windows and macOS |
| `not readable (EACCES)` | The container may not read your files: `chmod -R a+rX content` |
| `is not a color` | Colors need quotes: `"#ff00e1"`. Without them, YAML treats `#` as a comment |
| `docker ps` shows `unhealthy` | The last change contains a mistake, see the log. The website keeps running |
| "This website has not been published yet" | There has not been a version without mistakes so far, see the log |
| A post is missing | Is `draft` set to `false`? Does the folder contain `index.md`? Is `blog` listed under `desktop`? |
| Icon not found | Search for the name on [simpleicons.org](https://simpleicons.org) and write it in lower case, without spaces |
| Link previews show the old text | Other services store previews for a while |
| `port is already allocated` | Choose another port, see [Quick start](#quick-start) |

## Privacy and security

- **Visitors:** no cookies, no tracking, no access log. The browser remembers only the window positions, and
  they never leave the device. Images you embed from other websites are loaded from there
- **Content:** scripts and unsafe links are removed from Markdown. A strict Content Security Policy blocks
  foreign scripts
- **Container:** no root rights, read-only file system, no additional privileges
- **Your files:** the web server only knows the finished website. Configuration, drafts and `_private/` are not
  reachable

## Questions

**Do I need to know how to program?**
No. You should be able to edit text files and type a few commands.

**Can several people write?**
Everyone who can edit the files in `content/`. There are no user accounts.

**Are there comments, a search or a contact form?**
No. They would need a database or an external service. Link to your mail address or social media instead.

**Does it work without JavaScript?**
The texts and links are readable, just without the desktop.

**Can I build my own interactive windows?**
Not with configuration alone. You can add them to the source code in `src/apps.tsx`.

**Is this an operating system?**
No, it only looks like one.

## Development

You need Node.js 22 or newer.

```bash
npm ci
npm test            # tests of the generator
npm run demo        # builds the starter website and shows it at http://localhost:4173
```

```
generator/          content -> website
├── cli.mjs         commands "serve" and "build"
├── content.mjs     reads and checks YAML and Markdown
├── render.mjs      HTML pages, RSS, sitemap
├── theme.mjs       presets and colors
├── markdown.mjs    Markdown -> safe HTML
├── messages.mjs    all texts in English and German
└── build.mjs       publishing, blocklist
src/                the desktop (React, TypeScript)
├── App.tsx         icons, start menu, taskbar, addresses
├── wm.ts           window manager
├── Window.tsx      move, resize, maximize
├── Sky.tsx         night sky
├── apps.tsx        contents of the windows
└── style.css
starter/            template for new websites
```

The interface is built once, when the image is created. The generator then only adds content, so a change
takes a moment instead of a full build.

Pull requests are welcome. Please run `npm test`, and add new texts in both languages.

## License

[MIT](LICENSE): use it, change it, share it, also commercially.

- Fonts: [Silkscreen](https://fontsource.org/fonts/silkscreen) and
  [IBM Plex Mono](https://fontsource.org/fonts/ibm-plex-mono), SIL Open Font License 1.1
- Brand icons: [Simple Icons](https://simpleicons.org). The collection is CC0, but some icons have their own
  license, shown on the website. Logos are trademarks of their owners, so please follow their brand guidelines
- The licenses of everything that is part of your website are at `/licenses.txt`

This is a hobby project. Questions and ideas are welcome, but there is no guaranteed support.
