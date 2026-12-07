# License audit — release package `v1.0.0`

Date: 2026-12-07
Package: `joplin-v1.0.0.acde.tar.gz`
SHA-256: `cd0418ba074c657a8e6d0f1a1641b94551d0ee2ed948e4f86a12ce8e9c5a765c`
Size: 104,984,729 bytes

This audit covers every component that is actually distributed in the release package. It does not assume that a dependency is safe because the app never loads it.

## Method

The release asset and `SHA256SUMS` were downloaded from the GitHub Release, the checksum was verified, and the archive was extracted into an empty directory:

```bash
gh release download v1.0.0 -p joplin-v1.0.0.acde.tar.gz -p SHA256SUMS
sha256sum -c SHA256SUMS
mkdir package && tar -xzf joplin-v1.0.0.acde.tar.gz -C package
```

The archive top level contains only:

```
backend
package.json
web
```

The engine runtime is `package/backend/engine/runtime/`; its npm tree is `package/backend/engine/runtime/app/node_modules`.

The installed tree was scanned with the script below. A package directory is counted when its `package.json` has a `name` and a `version`. Symlinked duplicates are counted once. A license file is a file in the package root whose name starts with `license`, `licence`, `copying`, or `notice`.

```python
import json, os, re
ROOT = 'package/backend/engine/runtime/app/node_modules'
lic_re = re.compile(r'^(licen[cs]e|copying|notice)(\.[a-z0-9]+)?$', re.I)
pkgs, seen = [], set()
for dirpath, dirnames, filenames in os.walk(ROOT):
    if 'package.json' not in filenames:
        continue
    try:
        data = json.load(open(os.path.join(dirpath, 'package.json')))
    except Exception:
        continue
    if not isinstance(data.get('name'), str) or 'version' not in data:
        continue
    real = os.path.realpath(dirpath)
    if real in seen:
        continue
    seen.add(real)
    pkgs.append((os.path.relpath(dirpath, ROOT), data))

stats = {'total': len(pkgs), 'file': 0, 'field_only': 0, 'neither': 0, 'file_no_field': 0}
field_only, neither = [], []
for rel, data in pkgs:
    lic = data.get('license')
    files = [f for f in os.listdir(os.path.join(ROOT, rel))
             if lic_re.match(f) and os.path.isfile(os.path.join(ROOT, rel, f))]
    if lic and files:
        stats['file'] += 1
    elif lic:
        stats['field_only'] += 1
        field_only.append((rel, lic))
    elif files:
        stats['file_no_field'] += 1
    else:
        stats['neither'] += 1
        neither.append(rel)
print(stats)
print(field_only)
print(neither)
```

## Results

```
{'total': 699, 'file': 579, 'field_only': 113, 'neither': 6, 'file_no_field': 1}
```

- 579 packages ship a license file.
- 113 packages declare a license in `package.json` but ship no license text.
- 6 packages have neither. Two are nested example directories, not installed packages: `@mapbox/node-pre-gyp/lib/util/nw-pre-gyp` and `github-from-package/example`. The four real packages are `node-bitmap`, `tkwidgets`, `format`, and `querystring`.
- One package ships a license file without a field.

The four real packages without a field or a file:

| Package | Version | Upstream | License status |
| --- | --- | --- | --- |
| `node-bitmap` | 0.0.1 | `nowelium/node-bitmap` | no license field, no file, GitHub reports no license |
| `tkwidgets` | 0.5.27 | `laurent22/tkwidgets` | no field, no file; GitHub reports MIT |
| `format` | 0.2.2 | `samsonjs/format` | no field, no file |
| `querystring` | 0.2.0 | `Gozala/querystring` | no field, no file |

Key packages:

| Package | Declared license | License file in package |
| --- | --- | --- |
| `joplin` 3.7.1 | AGPL-3.0-or-later | no |
| `@joplin/lib` 3.7.4 | AGPL-3.0-or-later | yes |
| `@joplin/renderer` 3.7.4 | AGPL-3.0-or-later | yes |
| `sqlite3` 5.1.6 | BSD-3-Clause | yes |
| `sharp` 0.34.5 | Apache-2.0 | yes |
| `@img/sharp-libvips-linux-x64` 1.2.4 | LGPL-3.0-or-later | no |
| `@img/sharp-libvips-linuxmusl-x64` 1.2.4 | LGPL-3.0-or-later | no |
| `terminal-kit` 3.1.2 | MIT | yes |
| `node-bitmap` 0.0.1 | none | no |

The package root has no `LICENSE`, no `LICENSE.md`, no `COPYING`, and no `THIRD_PARTY_NOTICES.md`:

```bash
ls package/LICENSE package/LICENSE.md package/COPYING package/THIRD_PARTY_NOTICES.md
# all four: No such file or directory
```

The app `package.json` also has no license field:

```
{"name": "app-joplin-lora-sys", "version": "0.0.0", "license": null}
```

## Why license texts are missing

`scripts/fetch-runtime.sh` removes documentation and source maps before the runtime is packaged:

```bash
find "$RUNTIME/app/node_modules" -type f \
  \( -name '*.md' -o -name '*.markdown' -o -name '*.map' -o -name '*.ts' \) -delete
```

Confirmed cases in the release tree:

- `joplin` declares AGPL-3.0-or-later but has no license file; the published npm tarball for `joplin@3.7.1` does not contain one either. The upstream repository's `LICENSE` is the text that applies.
- `path-scurry` declares BlueOak-1.0.0 but has no license file; the npm tarball ships `LICENSE.md`, which this prune deletes.

The Node runtime is the exception: `backend/engine/runtime/node/LICENSE` exists, and the archive contains no `LICENSE-BlueOak`.

## Distribution duties and current state

| Component | Duty | Current state |
| --- | --- | --- |
| AGPL-3.0-or-later Joplin engine (`joplin`, `@joplin/*`) | ship the license text and make the corresponding source available | source is public at the repo and at upstream `v3.7.24`; the license text is in the repo `LICENSE`, but **no AGPL text is in the release package** |
| LGPL-3.0-or-later libvips (`@img/sharp-libvips-*`) | ship the license text, keep the library unmodified, provide source | library is unmodified; **the libvips license file is not in the package**; the only LGPL text in the package is `node-notifier/vendor/snoreToast/LICENSE`, which belongs to snoreToast; source is published by the `@img` packages and the libvips project |
| MIT/BSD/ISC/Apache components | keep copyright and permission notices | 579 packages keep their files; 113 rely on metadata only |
| `node-bitmap` | no declared grant at all | distributed with the package; **no license to comply with and no permission text to show** |
| Node.js 22.23.4 | ship its license | `LICENSE` is present in the runtime |

The release package was built from tag `v1.0.0` before this audit. Publishing a corrected package would require a new tag and Release, which this task forbids. The gaps therefore stay in the released artifact and are disclosed in the README and `THIRD_PARTY_NOTICES.md`.

## What the next build must change

1. Copy `LICENSE`, `THIRD_PARTY_NOTICES.md`, and the Joplin notice into the package root.
2. Stop deleting license files: exclude `license*`, `licence*`, `copying*`, and `notice*` from the `*.md` prune, or restore them after pruning.
3. Ship the LGPL text and a written offer or URL for the libvips source.
4. Remove the unused musl `sharp` and libvips variants, or document why they must stay.
5. Resolve `node-bitmap`: remove the terminal UI dependency from the packaged tree, or obtain a written license from its author. `tkwidgets`, `format`, and `querystring` need the same decision or a recorded upstream grant.
6. Add the license field to the app `package.json`.

## Limits of this audit

- This is an engineering audit, not legal advice.
- The scan counts files and metadata; it does not decide whether a given use is fair or licensed.
- The audit ran on the `v1.0.0` archive only. Later source changes are out of scope until a new package is built.
