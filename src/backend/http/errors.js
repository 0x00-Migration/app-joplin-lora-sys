// Response envelopes and the single place that maps an error to a status.
import { join } from 'node:path'
import { engineRoot } from '../paths.js'

export class HttpError extends Error {
	constructor(status, code, message, headers) {
		super(message)
		this.status = status
		this.code = code
		this.headers = headers
	}
}

export function ok(data) {
	return Response.json({ ok: true, data })
}

export function fail(status, code, message, headers) {
	return Response.json({ ok: false, error: { code, message } }, { status, headers })
}

// docs/architecture.md: EINVAL 400, ENOENT 404, ECONFLICT 409, everything else 500.
export function statusFor(code) {
	if (code === 'EINVAL') return 400
	if (code === 'ENOENT') return 404
	if (code === 'ECONFLICT') return 409
	return 500
}

// The page must never see a filesystem path, including one embedded in an
// engine error message.
export function redact(message) {
	let text = String(message ?? '')
	const roots = [process.env.ACDE_APP_DATA, join(process.cwd(), '.data'), engineRoot(), process.cwd()]
		.filter((root) => typeof root === 'string' && root.length > 1)
		.sort((a, b) => b.length - a.length)
	for (const root of roots) text = text.split(root).join('<internal>')
	return text
}

export function toResponse(error) {
	if (error instanceof HttpError) {
		return fail(error.status, error.code, redact(error.message), error.headers)
	}
	const code = error?.code || 'EIO'
	return fail(statusFor(code), code, redact(error?.message || 'Unexpected error'))
}
