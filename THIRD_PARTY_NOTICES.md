# Third-party notices

This repository distributes three things: the app source, a Node.js runtime, and a production npm tree for the Joplin engine. The release package contains the runtime tree under `backend/engine/runtime/`, the built backend under `backend/`, and the page under `web/`.

The release package does **not** contain this repository's `LICENSE` or this file. It also contains no AGPL license text. See "License text gaps" below.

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
| Node.js (`engine/runtime/node`) | 22.23.4 linux-x64 | MIT and the licenses bundled in the official Node distribution; the archive ships one `LICENSE` file |

The Node archive in this release contains `LICENSE` only. It does not contain `LICENSE-BlueOak`.

## Native modules

| Component | Version | License | Loaded by the app |
| --- | --- | --- | --- |
| `sqlite3` | 5.1.6 | BSD-3-Clause | yes |
| `sharp` | 0.34.5 | Apache-2.0 | yes |
| `@img/sharp-linux-x64` | 0.34.5 | Apache-2.0 | yes, through sharp |
| `@img/sharp-libvips-linux-x64` | 1.2.4 | LGPL-3.0-or-later | yes, through sharp |
| `@img/sharp-linuxmusl-x64` | 0.34.5 | Apache-2.0 | no |
| `@img/sharp-libvips-linuxmusl-x64` | 1.2.4 | LGPL-3.0-or-later | no |
| `keytar` | 7.9.0 | MIT | no; the host passes `keytar: null` |

Both the glibc and musl sharp variants are installed and distributed. The musl variants (about 17 MB of libvips) are not loaded on the glibc target.

## Rendering

| Component | Version | License |
| --- | --- | --- |
| `markdown-it` | 13.0.2 | MIT |
| `highlight.js` | 11.11.2 | BSD-3-Clause |
| `katex` | 0.16.23 | MIT |

## CLI terminal UI

The Joplin CLI package pulls in its terminal UI. This app never starts that UI, but the packages are installed and distributed.

| Component | Version | License |
| --- | --- | --- |
| `terminal-kit` | 3.1.2 | MIT |
| `tkwidgets` | 0.5.27 | MIT, copyright Laurent Cozic (declared in `laurent22/tkwidgets`, not in `package.json`) |
| `node-bitmap` | 0.0.1 | No license is declared in the package, its registry metadata, or `nowelium/node-bitmap`. It is not loaded by this app. |

`node-bitmap` is a transitive dependency of `terminal-kit`. The runtime pruning step does not remove it, so it is distributed with the release.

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

A scan of the unpacked `node_modules` found 699 installed package directories (name and version present). 579 contain a license file; 113 declare a license field but contain no license text; 6 have neither a field nor a file. Of those 6, two are nested example directories inside other packages (`@mapbox/node-pre-gyp/lib/util/nw-pre-gyp`, `github-from-package/example`); the four real packages are `node-bitmap`, `tkwidgets`, `format`, and `querystring`.

## License text gaps

- `scripts/fetch-runtime.sh` deletes `*.md` files under `node_modules`. This removes license texts that upstream ships as `LICENSE.md`, including `path-scurry`'s. The published `joplin@3.7.1` npm tarball ships no license file at all.
- The release package has no root `LICENSE`, no `THIRD_PARTY_NOTICES.md`, and no AGPL text.
- The scan above counts distributed content, not runtime use. A package that is never loaded is still distributed and still carries its license terms.

Full method, commands, and counts: `docs/license-audit.md`.

## Source and license fulfillment

- This app's source is this repository: `https://github.com/0x00-Migration/app-joplin-lora-sys`. Its `LICENSE` carries the AGPL text. The release notes do not link to it, and the app has no About view.
- Joplin and `@joplin/*` source is available at the upstream tag and from npm. The exact versions are pinned above and in `engine/runtime/app/package-lock.json`.
- LGPL components (libvips) are used unmodified as shared libraries. Their source is published by the `@img/sharp-libvips-*` packages and by the libvips project.
- No component is modified in a way that hides its origin.

The gaps above cannot be closed without changing the build and publishing a new package. This audit is documentation-only, so the released package keeps them. `docs/license-audit.md` records the exact state and the required fix for the next build.
