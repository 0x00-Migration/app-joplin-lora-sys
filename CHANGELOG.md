# Changelog

## Unreleased

- Uploads keep UTF-8 file names: the page percent-encodes `x-file-name` and the
  backend decodes it, so a Chinese name no longer becomes mojibake.
- `notebooks.create` returns `ECONFLICT` when a live notebook with the same
  title exists under the same parent, as the action description promised.

## 1.0.0 — 2026-12-07

- Headless `@joplin/lib` 3.7.4 host over NDJSON with a real Joplin profile,
  single-writer lock, and stale-lock takeover.
- Bun backend: notebooks, notes, tags, resources, search, JEX export, and the
  four audit routes.
- Three-pane page with live preview, save state, search, tags, attachments,
  export, English and Chinese, and the Health view.
- Six Butler Actions: `create_notebook`, `create_note`, `update_note`,
  `tag_note`, `attach_image`, `search_notes`.
- Four audited features: link health, attachment integrity, tag usage, and
  duplicate note detection.
- `check.yml` builds and tests on every push; `release.yml` builds the tagged
  package with `SHA256SUMS`.
- CI artifact verified by SHA-256 and installed in the Dopame OS guest in three
  rounds; guest semantic operations and Actions recorded.
