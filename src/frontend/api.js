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

function timed(options, timeout) {
  if (!timeout) return { options, done: () => {} }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  return {
    options: { ...options, signal: controller.signal },
    done: () => clearTimeout(timer),
  }
}

function timeoutError() {
  const error = new Error('The request timed out.')
  error.code = 'ETIMEDOUT'
  return error
}

async function call(path, options, timeout) {
  const request = timed(options, timeout)
  try {
    const response = await fetch(path, request.options)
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
  } catch (error) {
    if (error?.name === 'AbortError') throw timeoutError()
    throw error
  } finally {
    request.done()
  }
}

export async function api(path, options = {}, { timeout = 0 } = {}) {
  return call(path, options, timeout)
}

export function jsonRequest(method, value) {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  }
}

export async function uploadBytes(noteId, bytes, fileName, mime, { timeout = 0 } = {}) {
  return call(
    `/api/notes/${encodeURIComponent(noteId)}/resources`,
    {
      method: 'POST',
      headers: {
        'content-type': mime || 'application/octet-stream',
        // Headers carry Latin-1; percent-encoding keeps non-ASCII names intact.
        'x-file-name': encodeURIComponent(fileName),
      },
      body: bytes,
    },
    timeout,
  )
}

export async function uploadResource(noteId, file, { timeout = 0 } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return uploadBytes(noteId, bytes, file.name, file.type || 'application/octet-stream', { timeout })
}
