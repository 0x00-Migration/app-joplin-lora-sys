// Every page and action request goes through this module so the response
// contract and the runtime's body-reading quirk live in one place.

// The runtime can hand out body chunks but never signal the end of the stream,
// so response.text() and response.json() may wait forever. Reading the
// declared length ends the body at the right byte.
export async function readBytes(response) {
  const header = response.headers.get('content-length')
  const length = header === null ? Number.NaN : Number(header)
  if (!response.body || !Number.isFinite(length) || length < 0) {
    return new Uint8Array(await response.arrayBuffer())
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  while (total < length) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.length
  }
  try {
    reader.cancel()?.catch(() => {})
  } catch {
    // Bytes are already read.
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

async function readJson(response) {
  const text = new TextDecoder().decode(await readBytes(response))
  return text ? JSON.parse(text) : null
}

export async function api(path, options = {}) {
  const response = await fetch(path, options)
  let body = null
  try {
    body = await readJson(response)
  } catch {
    body = null
  }
  if (!response.ok || body?.ok === false) {
    const error = new Error(body?.error?.message || `HTTP ${response.status}`)
    error.code = body?.error?.code || 'EIO'
    error.status = response.status
    throw error
  }
  return body?.data ?? body
}

export function jsonRequest(method, value) {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  }
}

export async function uploadResource(noteId, file) {
  const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}/resources`, {
    method: 'POST',
    headers: {
      'content-type': file.type || 'application/octet-stream',
      'x-file-name': file.name,
    },
    body: file,
  })
  const body = await readJson(response)
  if (!response.ok || body?.ok === false) {
    const error = new Error(body?.error?.message || `HTTP ${response.status}`)
    error.code = body?.error?.code || 'EIO'
    throw error
  }
  return body.data
}
