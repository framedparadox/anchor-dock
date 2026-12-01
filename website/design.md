# Anchor website — design specification

This document describes the whole of the `website/` folder: what it is for, how it looks, how it behaves, how it is built and how to change it. It records what the code does today. Where the document and the code disagree, the code is right and this document should be corrected.

**Contents**

1. [Overview](#1-overview)
2. [Design principles](#2-design-principles)
3. [Technology and files](#3-technology-and-files)
4. [Colour and theming](#4-colour-and-theming)
5. [Typography](#5-typography)
6. [Layout, shape and depth](#6-layout-shape-and-depth)
7. [Motion and feedback](#7-motion-and-feedback)
8. [Components](#8-components)
9. [Pages](#9-pages)
10. [Asset library](#10-asset-library)
11. [Arcade](#11-arcade)
12. [Accessibility](#12-accessibility)
13. [Privacy, storage and network requests](#13-privacy-storage-and-network-requests)
14. [SEO and performance](#14-seo-and-performance)
15. [Content and voice](#15-content-and-voice)
16. [Maintenance recipes](#16-maintenance-recipes)
17. [Testing checklist](#17-testing-checklist)
18. [Known gaps](#18-known-gaps)

---

## 1. Overview

The public home of **Anchor** (also written AnchorDock or Anchor Dock), a free, open-source dock and app launcher for Windows built with WinUI 3 and .NET. It also introduces the author, lists their other software, publishes an asset library and hosts five browser games.

- Canonical origin: `https://www.anchordock-app.com/`
- Author: Ajay Kontham, publishing as **framedparadox**
- Primary action: install Anchor from the Microsoft Store (`https://apps.microsoft.com/detail/9nlp5cwmkdj0`)
- Source: `https://github.com/framedparadox/anchor-dock` (MIT)
- Contact: `hello@anchordock-app.com`

## 2. Design principles

The site follows the habits of Apple product pages and apps.

1. **Restraint.** Large headlines, generous space, a centred reading column and two alternating surfaces.
2. **Show the real thing.** Real screenshots carry the message. Drawn demos are clearly illustrative.
3. **Colour is an accent.** The brand gradient appears in single headline phrases, art and games. Surfaces stay neutral.
4. **One theme system.** Components never hard-code a light or dark colour. Both themes come from the same tokens.
5. **Respond at once.** Controls react on press. Dragged things follow the pointer.
6. **Motion has a job** and can be interrupted. It always yields to `prefers-reduced-motion`.
7. **Local-first, like the product.** No analytics, accounts, tracking cookies or form back end.
8. **No build step.** Plain HTML, CSS and JavaScript.

## 3. Technology and files

| Concern | Choice |
|---|---|
| Markup | Static HTML5, one file per page |
| Styles | Hand-written CSS with custom properties |
| Scripts | Vanilla JavaScript, each file wrapped in an IIFE |
| Fonts | System stack first (San Francisco on Apple devices, Segoe UI on Windows); Inter from Google Fonts as fallback |
| Libraries | None |
| Hosting | Static host with the site at the domain root, serving `404.html` for unknown paths |
| Local preview | `python3 -m http.server --directory website`. `file://` cannot load the activity data or the design preview |

```
website/
├── index.html · apps.html · about.html · changelog.html · feedback.html · privacy.html · 404.html
├── games/            echo-dive · ghost-loop · cipher-rings · anchor-swing · mirror-twins
├── design.md · robots.txt · sitemap.xml
└── assets/
    ├── css/
    │   ├── site.css      Type, layout and shared components
    │   ├── theme.css     Colour, material and shadow tokens; theme toggle (load after site.css)
    │   ├── about.css     About page only
    │   └── arcade.css    Game pages only
    ├── js/
    │   ├── theme.js          Theme choice (in <head>, not deferred)
    │   ├── site.js           Reveals, cookie notice, menu, segmented controls, home interactions
    │   ├── motion.js         Spring, momentum and rubber-band helpers
    │   ├── contrib-city.js   Contribution calendar and skyline (About)
    │   ├── library.js        Screenshot viewer and design.md preview (About)
    │   ├── feedback.js       Feedback form
    │   └── arcade/           arcade.js (shared runtime) and one file per game
    ├── data/github-contributions.json
    └── img/                  Screenshots, icons, social image
        ├── apps/             Icons of the other apps
        └── games/            One square artwork (SVG) per game
```

## 4. Colour and theming

### Tokens

All colour tokens live in `theme.css`. Brand colours and the action blue live in `:root` in `site.css`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#fbfbfd` | `#000000` | Page and default stage |
| `--paper-2` | `#f5f5f7` | `#101012` | Alternate stage, footer, game boards |
| `--card` | `#ffffff` | `#1c1c1e` | Cards, consoles, grouped fields |
| `--fill` / `--fill-2` | black 5% / 9% | white 8% / 14% | Pills, tracks, quiet buttons |
| `--thumb` | `#ffffff` | `#48484a` | Segmented control selection |
| `--ink` | `#1d1d1f` | `#f5f5f7` | Primary text |
| `--ink-body` | `#333336` | `#d6d6db` | Long-form text, segmented labels |
| `--ink-2` | `#6e6e73` | `#a1a1a6` | Secondary text |
| `--ink-3` | `#707075` | `#8e8e93` | Meta text |
| `--hairline` | `#d2d2d7` | `#38383a` | Dividers |
| `--link` | `#0066cc` | `#2997ff` | Links |
| `--material`, `--material-thick` | translucent white | translucent grey | Navigation, sheets, tooltips |
| `--shadow-card`, `--shadow-raised` | soft shadow | hairline ring and depth | Elevation |
| `--heat-0` to `--heat-4` | grey to deep blue | grey to light blue | Contribution chart |

Fixed in both themes: `--blue #0071e3`, `--coral #ff5a36`, `--rose #f0306a`, `--violet #7b4dff`, `--azure #1f7cf0`, `--teal #22c3a6` and `--brand-gradient`.

### Always-dark surfaces

Add `.on-dark` to a component whose artwork needs darkness (the acrylic tile, the edge diagram, the command prompt). It redeclares the text tokens locally. The Echo Dive board and its start card are also always dark. Product logos sit on a light plate in both themes.

### How the theme is chosen

- `theme.js` applies `data-theme` to `<html>` before first paint. The key is `appsite-theme`.
- With no stored choice the site follows the system. Without scripts, a media query does the same.
- The toggle is created by script before the menu button. Changing theme cross-fades with the View Transitions API where available.
- `prefers-reduced-transparency` makes materials solid; `prefers-contrast: more` strengthens text and lines.
- Canvases read the tokens at draw time and refresh when the theme changes.

## 5. Typography

- `--font`: system fonts, then Inter. `--mono`: system monospace.
- Body: 17px, line height 1.47, letter spacing −0.022em.
- Headlines tighten as they grow: from −0.02em at 28px to about −0.035em at 96px, with line height near 1.0–1.1.
- Weights: 700 headlines, 600 emphasis and labels, 500 ledes and controls, 400 body.
- Numbers that change use tabular figures.

| Role | Class | Size |
|---|---|---|
| Hero | `.hero .headline` | clamp(48px, 8vw, 96px) |
| Headline | `.headline` / `--md` / `--sm` | up to 80 / 56 / 40px |
| Statement | `.statement` | clamp(32px, 4.6vw, 56px) |
| Lede | `.lede` | clamp(19px, 1.9vw, 24px) |
| Eyebrow | `.eyebrow` | clamp(17px, 1.6vw, 21px) |

## 6. Layout, shape and depth

- Containers: `.wrap` 980px, `.wrap-wide` 1200px, documents 720px, feedback 640px, game 640px. Gutter 22px; navigation 52px.
- Stages: `.stage` (paper) and `.stage--alt`. Alternate them down a page.
- Section padding: clamp(88px, 12vw, 150px); app sections clamp(56px, 7vw, 88px).
- Radii: pills 980px; large cards 28px (console 32px); medium 18px; small 12px; app icons about 22%.
- Elevation: resting cards use `--shadow-card`; hovered, floating and media surfaces use `--shadow-raised`.
- Materials: translucent fill with `backdrop-filter`. Do not stack one translucent surface on another.

### Breakpoints

| Width | Changes |
|---|---|
| ≤ 1068px | Bento and four-column grids reduce; arcade cards stack below 1000px |
| 1024–1100px | Navigation gaps tighten |
| ≤ 1023px | Navigation becomes a full-height menu |
| ≤ 833px | Tabs, split rows, download card, work tiles stack |
| ≤ 734px | Comparison table and specs stack; statistics and footer use two columns |
| ≤ 600px | Grids become one column |
| < 520px (chart) | The activity view shows the last 26 weeks |
| ≤ 339px | The navigation Download button is hidden |

No page may scroll sideways at 320px or wider.

## 7. Motion and feedback

- Easing: `--ease-out` (settle) and `--ease-spring` (a gentle overshoot).
- Press: buttons, pills, cards and icon buttons shrink slightly on `:active`, in 100ms.
- Springs (`motion.js`): described by *response* and *damping*. Damping 1 for ordinary movement; below 1 only after a flick, drag or impact. A spring starts from its current value and keeps its velocity when re-targeted.
- Gestures hand their velocity to the spring and use momentum projection to choose where to settle. Past a limit they rubber-band.
- Reveals: fade and 24px rise, 0.8s, once.
- Segmented controls: the thumb slides to the selection.
- Screenshot viewer: grows from the thumbnail and returns to it.
- Continuous loops are limited to the home page demos and the games.

**Reduced motion:** transitions are instant, reveals show immediately, scripted loops do not run, springs jump to their target, particles and screen shake are off, and the contribution view appears already built. Games still animate their moving pieces, because movement is the content.

## 8. Components

| Component | Notes |
|---|---|
| Navigation `.nav` | Same ten links on every page; current page marked with `aria-current`. Material background. Mobile menu locks the page and closes with Escape |
| Footer `.footer` | Same four columns and legal links on every page; some pages add notes |
| Buttons | `.btn`, `.btn--ghost`, `.btn--quiet`, `.btn--small`, `.store-btn`, `.round-btn`, `.icon-btn`, `.app-pill`, `.more` |
| Segmented control | `.segmented` > `.segmented__item`. Selection is `aria-selected`, `aria-pressed`, `aria-current` or a checked radio |
| Cards | `.tile` (home bento), `.pcard`, `.app-card`, `.work__tile`, `.game-card`, `.change` (changelog) |
| Comparison | A real `<table class="compare">` that stacks on phones |
| Form | `.field-group` > `.field`, grouped like an iOS list, with inline validation |
| Cookie notice | Created by script, bottom right, informational only |

## 9. Pages

**Home** — hero, statement and statistics, highlights, closer-look tabs, magnification demo, three split features, settings tour, comparison table, privacy, details, one download card, cheat sheet, tech specs, FAQ, open source.

**More Apps** — Cross-platform (`#desktop`), Windows (`#windows`), VS Code extensions (`#extensions`), MCP and CLI (`#cli`).

**About** — introduction; *What I make* (five linked tiles); three principles; *A year, built up* (`#github`); asset library (`#asset-library`).

**Changelog** — one row per release, newest first: a sticky version column and cards labelled New, Changed or Fixed. The full history is `CHANGELOG.md` in the repository.

**Feedback** — message type, optional name and email, message. The button opens the visitor's mail app with the message written; *Copy message* is the alternative. Without scripts the form posts to `mailto:`.

**Privacy** — the policy for the Anchor app.

**404** — large gradient numeral, the requested path as text, and links home and to the Arcade. Root-relative URLs; `noindex`.

### Contribution view

A 2D canvas drawing of one year: one block per day, height by the square root of that day's count, colour by level, the busiest day in coral.

- *Calendar* is the flat view with month names; *Skyline* tilts and turns it. A spring moves between them. The first time it scrolls into view it rises, week by week.
- Drag the skyline to turn it. Hover or tap reads a day; arrow keys, Home and End do the same for keyboards.
- It redraws only while something is moving.
- Data is a static snapshot, because GitHub has no browser-readable contribution calendar:

```json
{ "username": "…", "source": "…", "fetchedAt": "YYYY-MM-DD", "total": 0, "weeks": 53,
  "peak": { "date": "YYYY-MM-DD", "label": "D Mon YYYY", "commits": 0, "week": 0, "day": 0 },
  "days": [ { "date": "YYYY-MM-DD", "day": 0, "week": 0, "level": 0, "commits": 0 } ] }
```

## 10. Asset library

Location: `about.html#asset-library`.

| Group | Contents | Actions |
|---|---|---|
| Arcade (`#arcade`) | Five games as cards with their artwork | Play |
| Screenshots (`#screenshots`) | Twelve product screenshots | Open in the viewer; download |
| Design (`#design`) | `design.md` | Open, download, preview |

**Rule: logos are never added to the asset library.** This excludes `logo.png`, `icon-180.png`, `icon-32.png`, `og.jpg` (it contains the logo), everything in `assets/img/apps/`, and `s-about.webp` (it shows the logo). Logos may appear elsewhere, such as the About tiles.

The viewer is a `<dialog>`: arrow keys or swipe to move, Escape or a click outside to close. Without scripts each item is a plain link to the image.

## 11. Arcade

### Page layout

Game switcher → artwork, title and tagline → **console** (statistics and icon buttons, board with its start or result card, actions) → status line → *How to play* in three steps → the other four games.

The console's width follows the viewport height (`--ratio` and `--chrome`) so the board and its controls fit on screen. Starting a round scrolls it into view if needed.

### Shared runtime (`arcade.js`, global `Arcade`)

| Member | Purpose |
|---|---|
| `store` | Numbers in `localStorage` under `arcade:<key>` |
| `colors`, `alpha`, `shade` | Theme palette and colour helpers |
| `canvas` | Fixed logical size, redrawn sharply at the displayed size |
| `roundRect`, `circle`, `glow`, `orb` | Drawing helpers |
| `loop` | Animation frames with `dt` capped at 0.05s |
| `effects` | Particles, floating labels, screen shake |
| `sound`, `haptic` | Short synthesised tones and vibration, both off when muted |
| `controls` | Keys, taps, and drags that keep stepping while the pointer moves |
| `overlay`, `hideOverlay` | Start, pause and result card with statistics and a badge |
| `say`, `stat` | Live status line and statistics |

Required elements: `#console`, `#board`, `#overlay`, `#ov-badge`, `#ov-title`, `#ov-text`, `#ov-stats`, `#ov-btn`, `#sound`, `#game-status`. Scripts load in this order: `site.js`, `motion.js`, `arcade.js`, the game.

### The games

| Game | Rules in brief | Controls | Best score key |
|---|---|---|---|
| **Echo Dive** (600×600) | Maze from 7×7 to 17×17, seen only by sonar. Step or bump costs 1 air, ping 4; first ping free. Air = 1.6 × route + 30. Reach the beacon to descend | Arrows, WASD, drag; Space or tap pings; restart | `echo-dive` |
| **Ghost Loop** (600×600) | Each route to a star becomes a ghost that walks it back and forth; harmless for 1.2s. Fixed 60Hz simulation | Held keys; drag (relative on touch); P pauses; restart | `ghost-loop` |
| **Cipher Rings** (560×560) | 3–6 rings of 8 positions; a ring may drag one other. Align every notch. Shortest solution found by breadth-first search | Drag with flick, or tap a side; arrows; Z undo, R reset, H hint | `cipher-rings` |
| **Anchor Swing** (600×460) | Release a pendulum into a berth. Catch 1, dead centre 3 plus streak. Wind from the 4th catch, drift after 8. Three misses end | Press the board or button; Space, Enter; restart | `anchor-swing` |
| **Mirror Twins** (640×320) | Two 6×6 boards, one input, the right side mirrored. Both must be home on the same move | Drag, arrows, buttons; Z undo, R reset, H hint | `mirror-twins` |

A *Perfect* badge means the shortest solution without a hint. Ghost Loop pauses itself when the tab is hidden.

## 12. Accessibility

- Skip link, landmarks, one `h1` per page, visible focus.
- Text meets WCAG AA contrast in both themes; check new text in both.
- Tabs support arrows, Home and End. The menu makes the page behind it inert.
- Icon-only buttons have labels; decorative art is hidden from assistive technology.
- Reduced motion, reduced transparency and increased contrast are honoured.
- Games work by keyboard, pointer and touch and announce results. The boards are visual: Echo Dive, Ghost Loop and Anchor Swing are not playable without sight.
- Colour is not the only cue: twins keep to their own board, rings are numbered, a new ghost has a dashed ring.

## 13. Privacy, storage and network requests

- No cookies, analytics, advertising or tracking.
- `localStorage`: `appsite-theme`, `appsite-cookie-notice`, `arcade:echo-dive`, `arcade:ghost-loop`, `arcade:cipher-rings`, `arcade:anchor-swing`, `arcade:mirror-twins`, `arcade:sound`.
- Third-party requests: Google Fonts only. The provider sees the visitor's IP address as with any web request.
- Forms use the visitor's mail app. The clipboard is written only when *Copy message* is pressed.
- The Privacy Policy page covers the Anchor app, not this website.
- If analytics or any cookie is ever added, replace the cookie notice with a real consent control first.

## 14. SEO and performance

- Every indexable page has a title, description, canonical URL and social tags using `og.jpg`.
- Home includes `SoftwareApplication` JSON-LD. `sitemap.xml` lists the public pages; `404.html` is excluded.
- No framework, bundle or library. Screenshots are WebP and lazy-load below the fold.
- Scroll work is batched into one animation frame. Canvases cap resolution at 2×.
- The contribution view draws only while moving.

## 15. Content and voice

- Short, plain, confident sentences. Say what something does.
- A light nautical flavour in headlines and empty states, never where precision matters.
- Sentence case for headings.
- Claims must match the code: privacy, sizes, versions, shortcuts.
- Match the spelling of the surrounding page.

## 16. Maintenance recipes

**Add a page** — copy an existing document page, set title, description, canonical and social tags, load `site.css`, `theme.css`, `theme.js` (head) and `site.js` (end), mark the current navigation link and add it to the sitemap.

**Change the navigation or footer** — they are repeated in every HTML file (there is no include system). Edit all twelve and check widths between 1024 and 1100px.

**Add an app** — add an `article.app-card` in `apps.html` and its icon in `assets/img/apps/`; mention it on About if it matters.

**Add a game** — add `games/<slug>.html` (copy an existing one), `assets/js/arcade/<slug>.js` and `assets/img/games/<slug>.svg`; then update every switcher and *More in the Arcade* list, the About grid, the sitemap and section 11.

**New release** — update the version on the home page (hero, Tech Specs, JSON-LD) and add a row to `changelog.html`.

**Refresh activity** — replace `assets/data/github-contributions.json`.

**Change a colour** — edit `theme.css` in all three places: light, `data-theme="dark"` and the system dark fallback.

## 17. Testing checklist

- Every page in light and dark at 320, 390, 834, 1024, 1100 and 1440px.
- No console errors; all local links and anchors resolve.
- Theme choice, sound setting and cookie dismissal survive navigation.
- Keyboard only: skip link, menu, tabs, activity chart, screenshot viewer, feedback form, one round of each game.
- Touch: drag in each game, viewer swipe, skyline turn.
- Reduced motion on; scripts off.
- A deep unknown URL shows the styled 404 with status 404.

## 18. Known gaps

1. Navigation and footers are duplicated by hand across files.
2. The settings tour includes a screenshot showing version 1.2.0.
3. Screenshots show real Windows file paths; retake them if that matters.
4. The privacy page describes the app only; the website's storage is described here and by the cookie notice, not in a published web privacy statement.
5. The contribution data is refreshed by hand.
