# Third-party notices

This repository distributes three things: the app source, a Node.js runtime, and a production npm tree for the Joplin engine. The release package contains all three under `engine/runtime/`.

## Primary component

| Component | Version | License | Copyright |
| --- | --- | --- | --- |
| `joplin` | 3.7.1 | AGPL-3.0-or-later | Laurent Cozic |
| `@joplin/lib` | 3.7.4 | AGPL-3.0-or-later | Laurent Cozic |
| `@joplin/renderer` | 3.7.4 | AGPL-3.0-or-later | Laurent Cozic |
| `@joplin/utils` | 3.7.4 | AGPL-3.0-or-later | Laurent Cozic |

The upstream notice is at `docs/licenses/joplin-LICENSE.txt`. The full AGPL text is in `LICENSE`. Upstream source for these versions is published at `https://github.com/laurent22/joplin/tree/v3.7.24` and on the npm registry under each package name and version.

This app is not the Joplin desktop application. It uses the Joplin engine and models. It does not use the Joplin logo or icon.

## Runtime

| Component | Version | License |
| --- | --- | --- |
| Node.js (`engine/runtime/node`) | 22.23.4 linux-x64 | MIT and the licenses bundled in the official Node distribution (`LICENSE`, `LICENSE-BlueOak`, and third-party notices inside the archive) |

## Native modules

| Component | Version | License | Loaded by the app |
| --- | --- | --- | --- |
| `sqlite3` | 5.1.6 | BSD-3-Clause | yes |
| `sharp` | 0.34.5 | Apache-2.0 | yes |
| `@img/sharp-libvips-linux-x64` | 1.2.4 | LGPL-3.0-or-later | yes, through sharp |
| `keytar` | 7.9.0 | MIT | no; the host passes `keytar: null` |

## Rendering

| Component | Version | License |
| --- | --- | --- |
| `markdown-it` | 13.0.2 | MIT |
| `highlight.js` | 11.11.2 | BSD-3-Clause |
| `katex` | 0.16.23 | MIT |

## CLI terminal UI

The Joplin CLI package pulls in its terminal UI. This app never starts that UI.

| Component | Version | License |
| --- | --- | --- |
| `terminal-kit` | 3.1.2 | MIT |
| `tkwidgets` | 0.5.27 | MIT, copyright Laurent Cozic (declared in its repository, not in `package.json`) |
| `node-bitmap` | 0.0.1 | No license is declared in the package, its registry metadata, or its repository. It is not loaded by this app. |

`node-bitmap` is a transitive dependency of `terminal-kit`. The runtime pruning step is under test. If the engine passes every test without it, it will not be distributed.

## Dependency tree summary

`engine/runtime/app/package-lock.json` has 719 package entries. The declared licenses in that lockfile are:

| License | Entries |
| --- | --- |
| MIT | 436 |
| Apache-2.0 | 113 |
| ISC | 86 |
| BSD-3-Clause | 18 |
| BlueOak-1.0.0 | 13 |
| BSD-2-Clause | 11 |
| 0BSD | 10 |
| LGPL-3.0-or-later | 10 |
| AGPL-3.0-or-later | 4 |
| Apache-2.0 AND LGPL-3.0-or-later | 3 |
| Apache-2.0 AND LGPL-3.0-or-later AND MIT | 1 |
| MPL-2.0-no-copyleft-exception | 1 |
| Python-2.0 | 1 |
| Unlicense | 2 |
| (BSD-3-Clause AND Apache-2.0) | 1 |
| (MIT OR WTFPL) | 1 |
| (AFL-2.1 OR BSD-3-Clause) | 1 |
| (MIT AND Zlib) | 1 |
| (BSD-2-Clause OR MIT OR Apache-2.0) | 1 |
| No `license` field | 5 |

The lockfile includes optional platform variants (`@img/sharp-*` for other operating systems) that are not installed on linux-x64. Every installed package keeps its own `LICENSE` file under `node_modules/`.

## Source and license fulfillment

- This app's source is this repository. The release notes and the app's About view link to it.
- Joplin and `@joplin/*` source is available at the upstream tag and from npm. The exact versions are pinned above and in `engine/runtime/app/package-lock.json`.
- LGPL components (libvips) are used unmodified as shared libraries.
- No component is modified in a way that hides its origin.
