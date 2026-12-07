import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function dataDir() {
	const dir = process.env.ACDE_APP_DATA || join(process.cwd(), '.data')
	mkdirSync(dir, { recursive: true })
	return dir
}

export function profileDir() {
	const dir = join(dataDir(), 'profile')
	mkdirSync(dir, { recursive: true })
	return dir
}

export function exportsDir() {
	const dir = join(dataDir(), 'exports')
	mkdirSync(dir, { recursive: true })
	return dir
}

// In the bundle the engine sits next to server.js; in the repository it sits
// at the project root. Tests import this module directly, so both must work.
export function engineRoot() {
	const here = import.meta.dir
	const candidates = [
		join(here, 'engine'),
		join(here, '..', '..', 'engine'),
		join(process.cwd(), 'engine'),
	]
	return candidates.find((candidate) => existsSync(join(candidate, 'host.cjs'))) || candidates[0]
}
