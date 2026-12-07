// Renders the note Markdown that the page shows in its preview pane. The
// renderer escapes first and only rebuilds the small Markdown subset the
// editor advertises; raw HTML in a note is never executed.

const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character])
}

function safeUrl(value) {
  const url = String(value).trim()
  if (!url) return null
  if (/^(https?:|mailto:)/i.test(url)) return url
  if (url.startsWith(':/')) return `/api/resources/${encodeURIComponent(url.slice(2))}`
  if (url.startsWith('/api/resources/')) return url
  if (url.startsWith('#')) return url
  return null
}

function inline(text) {
  let output = escapeHtml(text)
  const code = []
  output = output.replace(/`([^`]+)`/g, (all, body) => {
    code.push(`<code>${body}</code>`)
    return `\u0000${code.length - 1}\u0000`
  })
  output = output.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (all, alt, url) => {
    const href = safeUrl(url)
    return href ? `<img src="${href}" alt="${alt}" loading="lazy">` : alt
  })
  output = output.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, url) => {
    const href = safeUrl(url)
    return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : label
  })
  output = output.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  output = output.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  output = output.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  output = output.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>')
  output = output.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  output = output.replace(/\n/g, '<br>')
  output = output.replace(/\u0000(\d+)\u0000/g, (all, index) => code[Number(index)] ?? '')
  return output
}

export function renderMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
  const html = []
  let paragraph = []
  let list = null
  let inCode = false

  const flushParagraph = () => {
    if (!paragraph.length) return
    html.push(`<p>${inline(paragraph.join('\n'))}</p>`)
    paragraph = []
  }
  const closeList = () => {
    if (!list) return
    html.push(`</${list}>`)
    list = null
  }

  for (const line of lines) {
    if (/^```/.test(line)) {
      if (inCode) {
        html.push('</code></pre>')
        inCode = false
      } else {
        flushParagraph()
        closeList()
        html.push('<pre><code>')
        inCode = true
      }
      continue
    }
    if (inCode) {
      html.push(`${escapeHtml(line)}\n`)
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      closeList()
      continue
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      flushParagraph()
      closeList()
      const level = heading[1].length
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushParagraph()
      closeList()
      html.push('<hr>')
      continue
    }
    const quote = line.match(/^>\s?(.*)$/)
    if (quote) {
      flushParagraph()
      closeList()
      html.push(`<blockquote>${inline(quote[1])}</blockquote>`)
      continue
    }

    const unordered = line.match(/^\s*[-*+]\s+(.*)$/)
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (unordered || ordered) {
      flushParagraph()
      const next = unordered ? 'ul' : 'ol'
      if (list !== next) {
        closeList()
        html.push(`<${next}>`)
        list = next
      }
      const content = (unordered || ordered)[1]
      const task = content.match(/^\[([ xX])\]\s+(.*)$/)
      if (task) {
        const checked = task[1].trim().length > 0
        html.push(
          `<li class="task${checked ? ' done' : ''}"><span class="task-box" aria-hidden="true">${checked ? '✓' : ''}</span>${inline(task[2])}</li>`,
        )
      } else {
        html.push(`<li>${inline(content)}</li>`)
      }
      continue
    }

    paragraph.push(line)
  }

  if (inCode) html.push('</code></pre>')
  flushParagraph()
  closeList()
  return html.join('')
}
