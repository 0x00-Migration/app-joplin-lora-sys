// Request body reading and field validation. Every failure is EINVAL (400):
// the client sent something the contract does not accept.
import { HttpError } from './errors.js'

export const MAX_JSON = 6 * 1024 * 1024
export const MAX_UPLOAD = 32 * 1024 * 1024

const ALLOWED_MIME = [
	/^image\/[a-z0-9][a-z0-9.+-]*$/,
	/^audio\/[a-z0-9][a-z0-9.+-]*$/,
	/^video\/[a-z0-9][a-z0-9.+-]*$/,
	/^text\/plain$/,
	/^text\/markdown$/,
	/^text\/x-markdown$/,
	/^application\/pdf$/,
	/^application\/zip$/,
	/^application\/x-zip-compressed$/,
]

// Reads at most `limit` bytes. The declared length is checked first so an
// oversized upload is rejected before its body is buffered, and the stream is
// counted as well because a chunked request has no trustworthy length.
export async function readCappedBytes(request, limit, label) {
	const declared = Number(request.headers.get('content-length') || 0)
	if (Number.isFinite(declared) && declared > limit) {
		throw new HttpError(400, 'EINVAL', `${label} is larger than ${limit} bytes`)
	}
	if (!request.body) return new Uint8Array(0)

	const reader = request.body.getReader()
	const chunks = []
	let total = 0
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			total += value.byteLength
			if (total > limit) {
				await reader.cancel().catch(() => {})
				throw new HttpError(400, 'EINVAL', `${label} is larger than ${limit} bytes`)
			}
			chunks.push(value)
		}
	} finally {
		reader.releaseLock()
	}

	const bytes = new Uint8Array(total)
	let offset = 0
	for (const chunk of chunks) {
		bytes.set(chunk, offset)
		offset += chunk.byteLength
	}
	return bytes
}

export async function readJson(request, limit = MAX_JSON) {
	const bytes = await readCappedBytes(request, limit, 'Request body')
	if (bytes.byteLength === 0) return {}
	let value
	try {
		value = JSON.parse(new TextDecoder().decode(bytes))
	} catch {
		throw new HttpError(400, 'EINVAL', 'Body must be valid JSON')
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new HttpError(400, 'EINVAL', 'Body must be a JSON object')
	}
	return value
}

export function str(value, name, { required = false, max = 0 } = {}) {
	if (value === undefined || value === null) {
		if (required) throw new HttpError(400, 'EINVAL', `${name} is required`)
		return undefined
	}
	if (typeof value !== 'string') throw new HttpError(400, 'EINVAL', `${name} must be a string`)
	if (required && !value.trim()) throw new HttpError(400, 'EINVAL', `${name} must not be empty`)
	if (max > 0 && value.length > max) throw new HttpError(400, 'EINVAL', `${name} is longer than ${max} characters`)
	return value
}

export function bool(value, name) {
	if (value === undefined || value === null) return undefined
	if (typeof value !== 'boolean') throw new HttpError(400, 'EINVAL', `${name} must be a boolean`)
	return value
}

export function integer(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER, fallback } = {}) {
	if (value === undefined || value === null || value === '') {
		if (fallback !== undefined) return fallback
		return undefined
	}
	const number = typeof value === 'number' ? value : Number(value)
	if (!Number.isInteger(number) || number < min || number > max) {
		throw new HttpError(400, 'EINVAL', `${name} must be an integer between ${min} and ${max}`)
	}
	return number
}

export function normalizeMime(raw) {
	return String(raw || '').split(';')[0].trim().toLowerCase()
}

export function assertAllowedMime(mime) {
	if (!ALLOWED_MIME.some((pattern) => pattern.test(mime))) {
		throw new HttpError(400, 'EINVAL', `Unsupported file type: ${mime || 'unknown'}`)
	}
}
