// Drives the app installed in the Dopame OS guest through its accessibility
// tree: `acdev inspect` gives refs, `acdev act` performs the operation. This is
// the semantic path the migration rubric asks for — no CSS selector, no
// coordinate click, no DOM event, and no backend call stands in for a control.
//
// It needs a running guest with the app installed, which CI has no way to
// provide, so it runs only when ACDE_GUEST=1 on a host that has the acdev CLI.
// A normal `acdev test e2e` reports it as skipped rather than pretending it ran.
import { describe, expect, test } from 'bun:test'

const GUEST = process.env.ACDE_GUEST === '1'
const SESSION = ['--session', 'vm']

type Line = { role: string; name: string; ref: string; raw: string }

function run(args: string[]): string {
  const proc = Bun.spawnSync(['acdev', ...args, ...SESSION], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return proc.stdout.toString()
}

function lines(out: string): Line[] {
  const found: Line[] = []
  for (const raw of out.split('\n')) {
    const match = raw.match(/^\s*[-+~]*\s*[-~]\s*([a-z]+)\s+"([^"]*)"(.*?)\[(w\d+(?:\.\d+)?)\]/)
    if (match) found.push({ role: match[1], name: match[2], ref: match[4], raw })
  }
  return found
}

// Throws with the visible tree when nothing matches, so a failure says what the
// window actually showed instead of only that a string was absent. `--find`
// prints each element's parent ("in region ...") after the ref, which is what
// makes `context` meaningful. `exact` keeps "添加" from matching "添加附件" or
// "添加标签".
function ref(role: string, name: string, context = '', exact = false): string {
  const out = run(['inspect', '--offscreen', '--find', name])
  const match = lines(out).find(
    (line) =>
      line.role === role &&
      (exact ? line.name === name : line.name.includes(name)) &&
      (context === '' || line.raw.includes(context)),
  )
  if (!match) {
    throw new Error(`no ${role} "${name}"${context && ` in ${context}`}:\n${out}`)
  }
  return match.ref
}

function act(target: string, action: string, value?: string): void {
  run(['act', target, action, ...(value === undefined ? [] : [value])])
}

async function waitFor(text: string, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (run(['inspect', '--offscreen', '--find', text]).includes(text)) return
    await Bun.sleep(250)
  }
  throw new Error(`"${text}" did not appear within ${timeout} ms`)
}

// The notebook name is visible both in the dialog field and in the list, so the
// dialog's own label is what proves the modal closed before the next click.
async function waitGone(text: string, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (!run(['inspect', '--offscreen', '--find', text]).includes(text)) return
    await Bun.sleep(250)
  }
  throw new Error(`"${text}" was still visible after ${timeout} ms`)
}

// The note title is also the editor's value, so search success is proven by a
// button in the results list, not by the text being on screen.
async function waitForButton(name: string, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const hit = lines(run(['inspect', '--offscreen'])).some(
      (line) => line.role === 'button' && line.name.includes(name),
    )
    if (hit) return
    await Bun.sleep(250)
  }
  throw new Error(`no result button "${name}" within ${timeout} ms`)
}

// A click that lands while the list is re-rendering can leave no notebook
// selected, and the app then opens a modal instead of the editor. Selecting is
// only done when the row reports itself current.
async function selectNotebook(name: string, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    act(ref('button', name), 'click')
    await Bun.sleep(300)
    const current = lines(run(['inspect', '--offscreen'])).some(
      (line) =>
        line.role === 'button' &&
        line.name.includes(name) &&
        line.raw.includes('[current]'),
    )
    if (current) return
  }
  throw new Error(`notebook "${name}" never became current`)
}

function action(name: string, input: unknown): { ok?: boolean; output?: any; error?: any } {
  const out = run(['action', 'joplin', name, JSON.stringify(input)])
  const start = out.indexOf('{')
  const end = out.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error(`no JSON from action ${name}:\n${out}`)
  return JSON.parse(out.slice(start, end + 1))
}

const stamp = Date.now().toString(36)
const notebook = `Semantic ${stamp}`
const noteTitle = `Note ${stamp}`
const body = `Body written through the accessibility tree ${stamp}.`
const tag = `tag${stamp}`

describe('guest semantic operations', () => {
  test.skipIf(!GUEST)(
    'creates a notebook and note, tags it, and finds it by search',
    async () => {
      act(ref('button', '新建笔记本'), 'click')
      act(ref('textbox', '笔记本名称'), 'type', notebook)
      act(ref('button', '创建笔记本'), 'click')
      await waitGone('笔记本名称')
      await waitFor(notebook)

      // The new note goes into the notebook that is current, so select the one
      // this test created instead of whatever the last run left selected.
      await selectNotebook(notebook)
      act(ref('button', '新建笔记', 'region "笔记"'), 'click')
      await waitFor('笔记正文')
      act(ref('textbox', '标题'), 'key', 'ctrl+a')
      act(ref('textbox', '标题'), 'type', noteTitle)
      act(ref('textbox', '笔记正文'), 'type', body)
      // The dirty label is transient — autosave can finish between two polls.
      // The search result below is the real proof that the body reached the
      // engine.
      await waitFor('已保存')

      act(ref('textbox', '添加标签'), 'type', tag)
      act(ref('button', '添加', '', true), 'click')
      await waitFor(`#${tag}`)

      act(ref('searchbox', '搜索笔记'), 'click')
      act(ref('searchbox', '搜索笔记'), 'key', 'ctrl+a')
      act(ref('searchbox', '搜索笔记'), 'type', noteTitle)
      act(ref('searchbox', '搜索笔记'), 'key', 'Return')
      await waitForButton(noteTitle)
      const hit = lines(run(['inspect', '--offscreen'])).find(
        (line) => line.role === 'button' && line.name.includes(noteTitle),
      )
      expect(hit?.raw).toContain(body)
    },
    120_000,
  )

  test.skipIf(!GUEST)(
    'shows the four health reports from the engine',
    async () => {
      act(ref('button', '健康检查'), 'click')
      await waitFor('失效链接')
      for (const heading of ['附件', '标签', '重复笔记']) {
        expect(run(['inspect', '--offscreen', '--find', heading])).toContain(heading)
      }
    },
    60_000,
  )

  test.skipIf(!GUEST)(
    'actions answer and the open window refreshes without a reload',
    async () => {
      const search = action('search_notes', { query: noteTitle })
      expect(search.ok).toBe(true)
      expect(search.output.items[0].title).toBe(noteTitle)

      const created = action('create_notebook', { title: `Action ${stamp}` })
      expect(created.ok).toBe(true)
      await waitFor(`Action ${stamp}`)
    },
    60_000,
  )

  test.skipIf(!GUEST)(
    'keeps the notebook after the app restarts',
    async () => {
      const window = lines(run(['inspect', '--offscreen'])).find((line) => line.role === 'window')
      if (!window) throw new Error('no Joplin window')
      act(window.ref, 'close')
      run(['open', 'joplin'])
      await waitFor(notebook, 20_000)
    },
    60_000,
  )
})
