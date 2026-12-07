import { ok, toResponse } from './src/backend/http/errors.js'
import { createRouter } from './src/backend/http/router.js'
import { routes } from './src/backend/http/routes.js'

const dispatch = createRouter(routes)

// A rejected promise outside the request path must be visible, not fatal.
process.on('unhandledRejection', (reason) => {
	console.error('[backend] unhandled rejection:', reason)
})

export default {
	async fetch(request) {
		try {
			const result = await dispatch(request)
			return result instanceof Response ? result : ok(result)
		} catch (error) {
			return toResponse(error)
		}
	},
}
