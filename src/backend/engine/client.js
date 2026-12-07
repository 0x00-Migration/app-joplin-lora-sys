// Spawns the headless Joplin host and speaks newline-delimited JSON with it.
// One host owns the profile, so every request is queued through this module.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { engineRoot, profileDir } from '../paths.js'

const TIMEOUT_MS = 60_000
const START_TIMEOUT_MS = 30_000

class EngineError extends Error {
	constructor(code, message) {
		super(message)
		this.code = code
	}
}

class EngineClient {
	#child = null
	#lines = null
	#pending = new Map()
	#nextId = 1
	#queue = Promise.resolve()
	#starting = null
	#started = false
	#version = ''
	#lastError = ''

	get state() {
		if (this.#lastError && !this.#child) return 'error'
		if (!this.#started) return 'starting'
		return 'ready'
	}

	get version() {
		return this.#version
	}

	get lastError() {
		return this.#lastError
	}

	async call(op, args = {}) {
		const run = async () => {
			await this.#ensureStarted()
			return this.#send(op, args)
		}
		const result = this.#queue.then(run, run)
		this.#queue = result.then(() => undefined, () => undefined)
		return result
	}

	async #ensureStarted() {
		if (this.#started && this.#child && this.#child.exitCode === null) return
		if (this.#starting) return this.#starting
		this.#starting = this.#start()
		try {
			await this.#starting
		} finally {
			this.#starting = null
		}
	}

	async #start() {
		const root = engineRoot()
		const node = join(root, 'runtime', 'node', 'bin', 'node')
		const host = join(root, 'host.cjs')
		if (!existsSync(node) || !existsSync(host)) {
			this.#lastError = 'Engine runtime missing. Run scripts/fetch-runtime.sh on Linux x86_64.'
			throw new EngineError('EIO', this.#lastError)
		}

		const child = spawn(node, [host], {
			stdio: ['pipe', 'pipe', 'pipe'],
			env: { ...process.env, NODE_ENV: 'production' },
		})
		this.#child = child
		this.#lines = createInterface({ input: child.stdout })

		this.#lines.on('line', (line) => {
			let message
			try {
				message = JSON.parse(line)
			} catch {
				return
			}
			const entry = this.#pending.get(message.id)
			if (!entry) return
			this.#pending.delete(message.id)
			clearTimeout(entry.timer)
			if (message.ok) entry.resolve(message.result)
			else entry.reject(new EngineError(message.error.code, message.error.message))
		})

		child.stderr.on('data', (chunk) => {
			const text = String(chunk).trim()
			if (text) console.error(`[joplin-engine] ${text}`)
		})

		child.on('exit', (code) => {
			this.#started = false
			this.#child = null
			for (const entry of this.#pending.values()) {
				clearTimeout(entry.timer)
				entry.reject(new EngineError('EIO', `Engine exited with code ${code}`))
			}
			this.#pending.clear()
		})

		const init = await this.#send('init', { profileDir: profileDir() }, START_TIMEOUT_MS)
		this.#version = init.appVersion
		this.#started = true
		this.#lastError = ''
	}

	#send(op, args, timeout = TIMEOUT_MS) {
		const child = this.#child
		if (!child || child.exitCode !== null) return Promise.reject(new EngineError('EIO', 'Engine is not running'))
		const id = this.#nextId++
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id)
				reject(new EngineError('EIO', `Engine timeout: ${op}`))
			}, timeout)
			this.#pending.set(id, { resolve, reject, timer })
			child.stdin.write(`${JSON.stringify({ id, op, args })}\n`)
		})
	}

	async shutdown() {
		if (!this.#child) return
		try {
			await this.#send('shutdown', {}, 5_000)
		} catch {
			// The process may already be gone.
		}
		this.#child.kill('SIGTERM')
		this.#child = null
		this.#started = false
	}
}

export const engine = new EngineClient()

process.on('exit', () => {
	void engine.shutdown()
})
process.on('SIGTERM', () => {
	void engine.shutdown().then(() => process.exit(0))
})
process.on('SIGINT', () => {
	void engine.shutdown().then(() => process.exit(0))
})
