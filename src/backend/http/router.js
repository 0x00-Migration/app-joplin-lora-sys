// Path matching only. Handlers live in routes.js so the 404/405 rules are
// decided in one place and stay consistent across every route.
import { HttpError } from './errors.js'

function compile(path) {
	const segments = path.split('/').filter(Boolean)
	return (parts) => {
		if (parts.length !== segments.length) return null
		const params = {}
		for (let i = 0; i < segments.length; i += 1) {
			const segment = segments[i]
			if (segment.startsWith(':')) {
				try {
					params[segment.slice(1)] = decodeURIComponent(parts[i])
				} catch {
					throw new HttpError(400, 'EINVAL', 'Malformed URL')
				}
			} else if (segment !== parts[i]) {
				return null
			}
		}
		return params
	}
}

export function createRouter(routes) {
	const compiled = routes.map((route) => ({ ...route, match: compile(route.path) }))

	return async function dispatch(request) {
		const url = new URL(request.url)
		const parts = url.pathname.split('/').filter(Boolean)
		let allowed = []

		for (const route of compiled) {
			const params = route.match(parts)
			if (!params) continue
			const handler = route.methods[request.method]
			if (handler) return handler({ request, url, params })
			allowed = [...new Set([...allowed, ...Object.keys(route.methods)])]
		}

		if (allowed.length) {
			throw new HttpError(405, 'EUNSUPPORTED', `Method not allowed: ${request.method} ${url.pathname}`, {
				allow: allowed.join(', '),
			})
		}
		throw new HttpError(404, 'ENOENT', `No route: ${request.method} ${url.pathname}`)
	}
}
