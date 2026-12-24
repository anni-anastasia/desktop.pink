<div align="center">

# desktop.pink

**Your personal website as a retro desktop.**
Draggable windows, a start menu, a music player, a picture gallery, an e-book reader and an animated pixel night sky.
You fill it in your browser or with YAML and Markdown files, the rest happens by itself.

[![Test](https://github.com/anni-anastasia/desktop.pink/actions/workflows/test.yml/badge.svg)](https://github.com/anni-anastasia/desktop.pink/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-ff00e1)](LICENSE)
![No tracking](https://img.shields.io/badge/tracking-none-9700e8)

![Moving a window, opening the start menu, reading a blog post and playing Snake](docs/demo.gif)

[Quick start](#quick-start) · [Admin panel](#admin-panel) · [Your content](#your-content) · [Your own modules](#your-own-modules) · [Settings](#settings) · [Themes](#themes) · [Going online](#going-online) · [Troubleshooting](#troubleshooting)

</div>

---

## Contents

- [What you get](#what-you-get)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Admin panel](#admin-panel)
  - [Password and second factor](#password-and-second-factor)
  - [Open it from the internet](#open-it-from-the-internet)
  - [Options of the panel](#options-of-the-panel)
- [Your content](#your-content)
  - [Every icon is a folder](#every-icon-is-a-folder)
  - [Windows with text](#windows-with-text)
  - [Links to other websites](#links-to-other-websites)
  - [Your profiles](#your-profiles-socials)
  - [Projects](#projects)
  - [Blog](#blog)
  - [Music](#music)
  - [Gallery](#gallery)
  - [Books](#books)
  - [Terminal](#terminal)
  - [Snake and GitHub](#snake-and-github)
  - [Icons](#icons)
  - [What Markdown can do](#what-markdown-can-do)
- [Your own modules](#your-own-modules)
- [Settings](#settings)
  - [Switch modules off or hide them](#switch-modules-off-or-hide-them)
  - [Background](#background)
  - [Language and texts](#language-and-texts)
  - [Blocklist](#blocklist)
- [Themes](#themes)
- [Going online](#going-online)
- [Static hosting](#static-hosting)
- [Update and backup](#update-and-backup)
  - [Upgrade to the admin panel](#upgrade-to-the-admin-panel)
  - [From version 0.1](#from-version-01)
- [Troubleshooting](#troubleshooting)
- [Privacy and security](#privacy-and-security)
- [Questions](#questions)
- [Development](#development)
- [License](#license)

## What you get

| | |
|---|---|
| 🎛️ **Admin panel** | Settings, posts, music and pictures in the browser, as a separate website with its own password |
| 📝 **No programming** | Links, projects, windows and posts are plain text files |
| ⚡ **Live** | Save a file, and the website is updated a moment later |
| 🛟 **Hard to break** | After a mistake the last working version stays online, and the log names file and line |
| 🎨 **Yours** | Four themes, every color adjustable, own windows, own icons, own wallpaper |
| 🌌 **Animated sky** | Twinkling stars and shooting stars, drawn by the browser, without a video file |
| 📱 **Phones** | Windows adapt to the small screen with the background still visible, and the back button closes them |
| 🔗 **Linkable** | Every window and every post has its own address and link preview |
| 🎵 **Media** | Music player with background music, picture gallery and e-book reader for your own files |
| 🧩 **Modules** | Every icon is a module. Add your own, from a text to a game or an API |
| 📰 **Blog** | Drafts, tags, images and an RSS feed |
| 🔒 **Private** | No tracking, no cookies, no fonts or scripts from other servers |
| 🌍 **Languages** | English and German included, all texts can be replaced |

## Screenshots

| Music | Gallery |
|---|---|
| ![Music player with folders and a playing track](docs/music.png) | ![Picture in the gallery](docs/gallery.png) |
| **Books** | **Snake** |
| ![Page of a book in the reader](docs/books.png) | ![Snake game](docs/snake.png) |

The four themes:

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
docker compose up -d --build
```

Open **http://localhost:8080**. That is your desktop.

The [admin panel](#admin-panel) is at **http://localhost:8081**. Its first password is in the log:

```bash
docker compose logs admin
```

> [!IMPORTANT]
> On Linux, run `id -u` and `id -g` first. If they do not both show `1000`, write your numbers into a file named
> `.env` next to `docker-compose.yml`, for example `ADMIN_USER=1001:1001`. Otherwise the panel cannot save.

Now change something: choose the theme `classic` on the page "Website" and save. Or do the same without the panel: open
`configs/site.yaml`, replace `theme: pink` with `theme: classic` and save the file. Then reload your desktop.

**Did it work?** The log tells you:

```bash
docker compose logs desktop --tail 20
```

```
ONLINE    11 windows, 1 sub-pages, 0 files, blocklist: off
```

Is port 8080 already in use? Start it with another one: `PORT=9000 docker compose up -d`. To keep the
port permanently, write `PORT=9000` into a file named `.env` next to `docker-compose.yml`. `ADMIN_PORT` does the same for
the admin panel.

**Your first steps**, in the panel or in the files:

1. `configs/site.yaml`: set `title`, `url` and `description`
2. `configs/about/content.md`: introduce yourself
3. `configs/socials/config.yaml` and `configs/projects/config.yaml`: replace the examples
4. Delete `configs/blog/posts/hello-world` or write your own post
5. `configs/github/config.yaml`: write your GitHub name after `user`
6. Put your own files into the `files/` folders of `music`, `gallery` and `books`
7. Remove icons you do not need from the list `desktop` in `configs/site.yaml`

## How it works

```mermaid
flowchart LR
    A["configs/<br>YAML, Markdown, media"] -->|save| B[Generator]
    B --> C{Everything<br>correct?}
    C -->|yes| D[New version goes online]
    C -->|no| E["Old version stays online,<br>log explains the mistake"]
    D --> F[Web server]
    E --> F
    F --> G[Visitors]
```

The result is a static website: there is no database, no login and nothing that runs code for visitors.
Generator and web server share one container. The admin panel is a second container that writes to `configs/`, exactly as
you would with a text editor. The website works without it.

The code of the icons is in `modules/`, your content in `configs/`. Changes in `configs/` are live, changes in
`modules/` need `docker compose up -d --build`.

## Admin panel

A website of its own at port 8081. The public website contains no code, no link and no login of the panel, and can only
read your files.

- **Everything from `configs/`:** title, colors, background, icons and their order, the settings of every module, texts,
  posts, music, pictures and books. Only the keys in `.env` are not in the panel
- **Markdown editor** with preview for posts and texts. Paste an image, and it is uploaded
- **History:** older versions of your texts and settings, and a trash for deleted files. The panel keeps the last 30
  versions of each text, and deleted files for 30 days
- **Files and panel together:** use both as you like. Comments in your YAML files stay. If a file was changed in the
  meantime, the panel asks before it overwrites anything

Saving publishes immediately. Only posts can be drafts.

### Password and second factor

The first start prints a random password into the log. You choose your own at the first login. On the page "Security" you can
switch on a second factor (2FA): a code from an app on your phone, with recovery codes in case you lose it.

Forgotten the password, or lost phone and recovery codes? This prints a new password, switches 2FA off and ends all sessions:

```bash
docker compose run --rm admin reset-password
```

### Open it from the internet

The panel can be reached from your whole network. Without HTTPS others in the same network could read your password, and the
panel warns you about it. For access from outside, use a reverse proxy with HTTPS and a name of its own:

```
admin.example.org {
    reverse_proxy localhost:8081
}
```

Then write `TRUST_PROXY=true` into `.env` and run `docker compose up -d`, so that failed logins are counted for the real address. Exactly one
proxy is supported. It has to pass on the `Host` header unchanged and set `X-Forwarded-Proto` and `X-Forwarded-For`. Caddy
does that by itself, and it must also allow large uploads (for Nginx: `client_max_body_size`). Make the port
reachable only from the proxy, as described in [Going online](#going-online), and switch on 2FA.

Use a name on which no other service runs. Browsers send cookies to every port of a name, so another service there would
receive the login cookie of the panel. That cookie alone cannot change anything or read settings, but it is enough to read
your uploaded files and blog posts, also drafts.

### Options of the panel

Write them into `.env` next to `docker-compose.yml`, then run `docker compose up -d`.

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN` | `1` | `0` switches the panel off |
| `ADMIN_PORT` | `8081` | port of the panel |
| `ADMIN_USER` | `1000:1000` | owner of `configs/` and `admin-data/` on Linux: the numbers from `id -u` and `id -g` |
| `ADMIN_MEMORY` | `1g` | most memory the panel may use |
| `MAX_UPLOAD_MB` | `2048` | largest file for an upload |
| `TRUST_PROXY` | `false` | `true` behind exactly one reverse proxy. Never without one, otherwise the limit for failed logins can be avoided |

## Your content

Everything here can also be done in the [admin panel](#admin-panel). The files are the same.

```
configs/
├── site.yaml          title, theme, background, order of the icons
├── about/             one folder for each icon
│   ├── config.yaml
│   └── content.md
├── blog/
│   ├── config.yaml
│   └── posts/
├── music/
│   ├── config.yaml
│   └── files/         your music, in folders as you like
├── …
├── icons/             your own icon images (optional)
├── favicon.svg        your own browser icon, also .png or .ico (optional)
└── _private/          never published
```

> [!IMPORTANT]
> Files and folders that start with `_` or `.` are never published. Everything else can
> become public: visitors can save your music, pictures and the text of your books. Only add files that you are
> allowed to share.

### Every icon is a folder

The name of the folder is the address: `configs/about` is `/about`. All folders have a `config.yaml` with the
same lines, and all of them are optional:

```yaml
use: text                # which module, if the folder has another name
enabled: true            # false switches it off
label: About me          # below the icon
icon: ▣                  # see Icons
description: Who I am    # for link previews
window:
  title: ABOUT ME.TXT
  width: 440             # size at first opening in pixels
  height: 330
settings: {}             # different for every module
strings: {}              # replaces texts of the module
```

`use` lets you have several icons of the same kind: `about` and `now` are both `use: text`. Without it, the
module with the name of the folder is used. Add the folder to `desktop` in `site.yaml`, and the icon appears.

These modules are included:

| Module | Shows |
|---|---|
| `text` | a window with Markdown text |
| `link` | an icon that opens another website |
| `socials`, `projects` | lists of your profiles and projects |
| `blog` | posts with an RSS feed |
| `music`, `gallery`, `books` | your files in folders, with player, picture viewer and reader |
| `terminal` | a pretend Linux terminal with your own files, also hidden ones |
| `snake` | a game |
| `github` | a GitHub profile, loaded from an API |

### Windows with text

```yaml
# configs/coffee/config.yaml
use: text
label: Coffee
icon: ☕
```

Write the text into `configs/coffee/content.md`. Images in the same folder work with `![Description](image.png)`.

### Links to other websites

```yaml
# configs/friends/config.yaml
use: link
label: Friends
icon: ♥
settings:
  url: https://example.net
```

### Your profiles (`socials`)

```yaml
# configs/socials/config.yaml
settings:
  items:
    - name: Mastodon
      url: https://mastodon.example/@you
      label: "@you@mastodon.example"
      icon: mastodon
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | name of the service |
| `url` | yes | `https:`, `http:`, `mailto:`, `tel:`, `matrix:`, `xmpp:` or a path like `/blog` |
| `label` | | text to show, otherwise the address |
| `icon` | | see [Icons](#icons) |

The start page marks these links with `rel="me"`. If you add your website to your Mastodon profile,
Mastodon can show the link as verified.

### Projects

```yaml
# configs/projects/config.yaml
settings:
  items:
    - name: My first project
      url: https://example.org
      description: One sentence about what it does.
      tags: [web, hobby]
```

Only `name` is required. `icon` works here too.

### Blog

```bash
cp -r configs/blog/posts/_template configs/blog/posts/my-post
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
Without images, a single file `posts/my-post.md` is enough.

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

### Music

Put your music into `configs/music/files/`. This folder is what visitors browse in the player, and folders in it
stay folders. `mp3`, `m4a`, `ogg`, `opus`, `flac` and `wav` work. Title, artist and cover come from the files.
The music goes on when the window is closed, and the taskbar has a button to pause it.

```yaml
# configs/music/config.yaml
settings:
  background:
    enabled: true
    play: chill         # a file or folder in files/, empty: everything
    volume: 0.3         # 0 to 1
    shuffle: true
```

With `background`, music starts at the **first click or key press** of a visitor. Browsers do not allow sound
before that. Visitors can switch it off in the taskbar, and it stays off at their next visit.

### Gallery

Put pictures into `configs/gallery/files/`, in folders if you like. `jpg`, `png`, `webp`, `gif` and `avif` work.
Please convert HEIC pictures from iPhones to JPG first.

Visitors get smaller copies without hidden data such as the GPS position. With `originals: true` they can also
download the unchanged files, **including this data**. The other settings are explained in
`configs/gallery/config.yaml`.

### Books

Put `.epub` files into `configs/books/files/`. Visitors read them in the window, with contents, text size and
remembered position. Books with copy protection (DRM) are skipped.

### Terminal

A pretend Linux shell for curious visitors. `configs/terminal/filesystem/` is its `/`, and everything you put there
can be found with `ls`, `cd`, `cat`, `grep`, `find` and other commands, including pipes, wildcards and the Tab key. Visitors
can only read: there is no real shell, and nothing they type leaves their browser.

```
configs/terminal/filesystem/
├── etc/motd                     greeting when the window opens
└── home/guest/                  visitors start here
    ├── readme.txt
    └── dot_secret/              becomes .secret, only "ls -a" shows it
        └── treasure.txt
```

- **Hidden files:** write `dot_` instead of the dot at the start of a name. Real names with `.` or `_` at the start
  are never published, so a forgotten `.env` stays private
- **Texts** can have up to 256 KB. Pictures, PDFs, music, videos and zip files are opened in a new tab with `open`
- **Dates:** `ls -l` shows when you last changed a file
- **Name in the prompt:** `user` and `host` in `configs/terminal/config.yaml`. The start folder is `home/<user>`

> [!WARNING]
> Hidden is not secret here either: all files are public, and they can be downloaded without the terminal. Use it
> for riddles and surprises, never for passwords or private data.

### Snake and GitHub

Both are also good examples for your own modules. Speed, size and walls of the game are in
`configs/snake/config.yaml`.

`github` shows a profile with its repositories. Change `user` in `configs/github/config.yaml` to your name. The
data comes directly from GitHub when a visitor opens the window, so GitHub sees their IP address.

### Icons

| You write | You get |
|---|---|
| `icon: ♫` or `icon: 🎧` | this character |
| `icon: github` | a brand icon, names from [simpleicons.org](https://simpleicons.org) in lower case |
| `icon: mail` | an envelope |
| `icon: cat.png` | your image `configs/icons/cat.png` |

### What Markdown can do

Headings, **bold**, *italic*, ~~strikethrough~~, links, lists, checklists, tables, quotes, code and
images. In addition, a safe selection of HTML works, for example:

```html
<details><summary>Spoiler</summary>Hidden text</details>
<video src="clip.mp4"></video>
<audio src="song.mp3"></audio>
```

Scripts, event handlers, styles and embedded pages (`iframe`) are removed.

These file types are published next to a post or text: `png` `jpg` `webp` `gif` `avif` `svg` `mp4`
`webm` `mp3` `ogg` `pdf` `txt` `zip`. The log mentions files of other types.

## Your own modules

```bash
npm ci                              # once, needs Node.js 22.18 or newer
npm run new-module my-thing         # or with -- --api or -- --game at the end
npm run dev                         # shows your changes immediately
```

This creates `modules/my-thing` with the code and `configs/my-thing` with the settings, and adds the icon to the
desktop. A module can read files, load data from an API, have its own taskbar control or be a game.
[MODULES.md](MODULES.md) explains everything. Keys for APIs belong in the file `.env`, never in `configs/`.

## Settings

The general settings are in `configs/site.yaml`. Only `title` and `url` are required.

```yaml
title: my desktop
url: https://example.org
lang: en
description: My desktop on the internet.
theme: pink
background: stars
desktop: [about, projects, blog, socials, music]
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
| `desktop` | everything | active modules: icons and their order, names of the folders in `configs/` |
| `hidden` | nothing | active modules without an icon, see [Switch modules off or hide them](#switch-modules-off-or-hide-them) |
| `start_windows` | first window | open windows at the start. The first one is on top, phones open only this one. `[]` starts with an empty desktop |
| `dont_click` | one answer | answer of the start menu entry "Do not click". A list gives random answers, `false` removes the entry |
| `strings` | | replaces texts of the interface |
| `blocklist` | off | see [Blocklist](#blocklist) |

### Switch modules off or hide them

```yaml
desktop: [about, projects, blog]   # active, with an icon
hidden: [music]                    # active, without an icon
```

- **Off:** folders that are in neither list are not published. `enabled: false` in the `config.yaml` of a folder
  switches it off too, even if it is listed
- **Hidden:** there is no icon on the desktop or in the start menu, and the sitemap leaves it out. Everything else
  works: the address (`/music`), links to it, `start_windows` and the control in the taskbar, for example for
  background music

If a name is in both lists, it is hidden. Without `desktop`, all modules are active.

> [!NOTE]
> Hidden is not secret: the content is public, and everyone who knows the address can open it.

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

The colors follow your theme. The sky stands still for visitors who prefer reduced motion.

**Your own image**

```yaml
background:
  type: image
  image: wallpaper.png  # in configs/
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
  close: Fermer
```

Texts of a module, for example "No projects yet.", are replaced with `strings` in its `config.yaml`. The names are
in `modules/<name>/module.mjs`.

<details>
<summary><b>All texts</b></summary>

| Name | English text |
|---|---|
| `start` | START |
| `start_menu` | Start menu |
| `minimize` | Minimize |
| `maximize` | Maximize |
| `restore` | Restore |
| `close` | Close |
| `loading` | Loading … |
| `load_failed` | This content could not be loaded. |
| `crashed` | This program has crashed. |
| `retry` | Try again |
| `folder` | Folder |
| `folder_up` | Up one folder |
| `folder_empty` | This folder is empty. |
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
`configs/_private/blocklist.txt`, one term per line, and activate the file in `site.yaml`:

```yaml
blocklist: _private/blocklist.txt
```

If a term appears anywhere, nothing is published, and the log shows where it was found. Parts of words,
file names and hidden characters count too. The contents of images, videos and PDFs are not checked.

If the setting is active but the file is missing, nothing is published either. The list itself is never
published. Keep in mind that it is a normal file: do not upload it to a public repository.
Git ignores `configs/_private/` in this project.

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

The file `.env` next to `docker-compose.yml` can contain keys for modules, one `NAME=value` per line.

The container runs without root rights and with a read-only file system. It only needs read access to
`configs/`.

</details>

## Static hosting

No server? Build the website once and upload the result, for example to GitHub Pages, Cloudflare Pages,
Netlify or any web space.

```bash
mkdir -p out
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD/configs:/content:ro" -v "$PWD/out:/out" \
  desktop.pink:local build --out /out
```

The finished website is in `out/`. Without Docker, use Node.js 22.18 or newer:

```bash
npm ci && npm run build
node --env-file-if-exists=.env generator/cli.mjs build --out out
```

- If the website is not at the top level of the domain, include the path in `url`:
  `https://you.github.io/my-site`
- Run the command again after every change
- Security headers come from the web server in the container. On other hosts you have to set them yourself

## Update and backup

**Update:** commit your changes first, then get the new version and build the image again.

```bash
git pull
docker compose up -d --build
```

**Backup:** `configs/`, `.env`, your own folders in `modules/` and `admin-data/` (login, history and trash of the panel). Keep
the backup private: `admin-data/auth.json` contains the secret of your second factor. Git ignores the `files/` folders with your
music, pictures and books as well as `.env` and `_private/`, so they need a backup of their own.

### Upgrade to the admin panel

If your version had no panel yet, the update starts it too. After it, **port 8081 is open in your network with a login page**.

- You want it: read the first password with `docker compose logs admin` and log in soon. On Linux check `ADMIN_USER` first, see
  [Quick start](#quick-start)
- You do not want it: write `ADMIN=0` into `.env` before the update
- Without Docker, Node.js 22.18 or newer is needed now
- Your own modules appear in the panel without a change

### From version 0.1

Your content was in `my-desktop/content/` before. Now it is in `configs/`, with one folder for each icon. Your old
folder is not changed or read any more, so copy your content after `git pull`:

| Before, in `my-desktop/` | Now |
|---|---|
| `content/site.yaml` | `configs/site.yaml`, with the same settings |
| `content/socials.yaml` | `configs/socials/config.yaml`, the list belongs under `settings:` → `items:` |
| `content/projects.yaml` | `configs/projects/config.yaml`, also under `settings:` → `items:` |
| `content/pages/about.md` | `configs/about/content.md`, only the text without the header |
| `content/blog/` | `configs/blog/posts/` |
| `content/icons/`, `content/_private/`, favicon | the same names in `configs/` |
| `.env`, changes in `docker-compose.yml` | the main folder |

The header fields of a page are now in the `config.yaml` of its folder, together with `use: text`:

| Before | Now |
|---|---|
| `title` | `label` |
| `icon`, `description` | the same names |
| `window_title`, `width`, `height` | `title`, `width` and `height` under `window:` |
| `draft: true` | `enabled: false` |

Then run `docker compose up -d --build` in the main folder instead of `my-desktop`. The addresses of your windows
and posts stay the same.

## Troubleshooting

First look at the log: `docker compose logs desktop --tail 20`. A mistake looks like this:

```
ERROR     socials/config.yaml, line 12: All sequence items must start at the same column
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
| `not readable (EACCES)` | The container may not read your files: `chmod -R a+rX configs` |
| `is not a color` | Colors need quotes: `"#ff00e1"`. Without them, YAML treats `#` as a comment |
| `docker ps` shows `unhealthy` | The last change contains a mistake, see the log. The website keeps running |
| "This website has not been published yet" | There has not been a version without mistakes so far, see the log |
| RSS links or link previews lead to `example.org` | Set `url` in `configs/site.yaml` to your own address |
| Music does not start by itself | Browsers allow sound only after the first click or key press |
| A picture or book is missing | Its name must not start with `_` or `.`. The log names files that cannot be used, for example HEIC pictures or books with DRM |
| A post is missing | Is `draft` set to `false`? Does the folder contain `index.md`? Is `blog` listed under `desktop` or `hidden`? |
| An icon is missing | Is its folder listed under `desktop` in `site.yaml`, and not under `hidden`? The log mentions folders that are in neither list |
| A new module shows "could not be loaded" | Build the image again: `docker compose up -d --build` |
| Icon not found | Search for the name on [simpleicons.org](https://simpleicons.org) and write it in lower case, without spaces |
| Link previews show the old text | Other services store previews for a while |
| `port is already allocated` | Choose another port, see [Quick start](#quick-start) |
| The panel cannot save, or its container stops with a message about rights | On Linux, `ADMIN_USER` must be the owner of `configs/` and `admin-data/`, see [Options of the panel](#options-of-the-panel) |
| The panel answers `bad_origin` | The reverse proxy changes the `Host` header. It must pass it on unchanged, including the port |
| Too many failed logins | Wait for the time shown. If somebody else is causing them, use `reset-password`: the printed password always works |
| A picture is skipped because of a "pixel limit" | Pictures may have up to 110 million pixels, covers of songs 60 million. Make it smaller |

## Privacy and security

- **Visitors:** no cookies, no tracking, no access log. The browser remembers window positions and settings
  such as volume, reading position or high scores, and they never leave the device. Images you embed from other websites are loaded from there.
  Modules such as `github` load data from other services when a visitor opens their window. These services then
  see the visitor's IP address. If you do not want that, switch the module off
- **Content:** scripts and unsafe links are removed from Markdown. A strict Content Security Policy blocks
  foreign scripts, and modules can only contact the hosts they name
- **Modules:** their code has full access to your website. Only install modules from people you trust
- **Pictures:** the gallery removes hidden data such as the GPS position, unless you publish the originals
- **Keys:** nothing is published if a key from `.env` appears on the website
- **Admin panel:** a separate container with its own port. It cannot read the keys in `.env`, and the public website cannot read
  its passwords. Passwords are only stored as a hash. It needs one cookie for the login and one to recognize your browser
- **Container:** no root rights, read-only file system, no additional privileges
- **Your files:** the web server only knows the finished website. Configuration, drafts and `_private/` are not
  reachable

## Questions

**Do I need to know how to program?**
No. You type a few commands for the installation, and the rest works in the [admin panel](#admin-panel).

**Can several people write?**
Everyone who can edit the files in `configs/` or knows the password of the admin panel. There is one login, no user accounts.

**Are there comments, a search or a contact form?**
No. They would need a database or an external service. Link to your mail address or social media instead.

**Does it work without JavaScript?**
The texts and links are readable, just without the desktop.

**Can I build my own interactive windows?**
Yes, see [Your own modules](#your-own-modules).

**Is this an operating system?**
No, it only looks like one.

## Development

You need Node.js 22.18 or newer.

```bash
npm ci
npm run dev         # live preview, updates after every change
npm test            # tests of the generator and the modules
npm run demo        # the finished website at http://localhost:4173
npm run admin:try   # the admin panel with a copy of configs/, password "try the panel"
```

```
modules/            the icons, one folder each, see MODULES.md
admin/              the admin panel, see admin/CONTRACT.md
├── server/         login, routes, files, history
└── ui/             the interface (React)
configs/            the content
generator/          configs -> website
├── cli.mjs         commands "serve" and "build"
├── content.mjs     reads site.yaml and all config.yaml files
├── modules.mjs     loads modules and gives them their tools (ctx)
├── settings.mjs    checks settings
├── cache.mjs       thumbnails, media and answers of APIs
├── render.mjs      HTML pages, sitemap
├── theme.mjs       presets and colors
├── markdown.mjs    Markdown -> safe HTML
├── messages.mjs    all texts in English and German
└── build.mjs       publishing, blocklist, check for keys
scripts/            "npm run new-module" with its templates, live preview
src/                the desktop (React, TypeScript)
├── App.tsx         icons, start menu, taskbar, addresses
├── modules.tsx     loads the windows of the modules
├── kit.tsx         everything modules may use
├── FileBrowser.tsx folders and files for music, gallery and books
├── wm.ts           window manager
├── Window.tsx      move, resize, maximize
└── Sky.tsx         night sky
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
