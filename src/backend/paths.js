import { mkdirSync } from 'node:fs'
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

export function engineRoot() {
	return join(import.meta.dir, '..', 'engine')
}
