// Test client for the headless engine host.
// Mirrors the backend's NDJSON client: one request at a time, no shared state.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export const OP_TIMEOUT_MS = 30_000

export function enginePaths(root) {
  return {
    root,
    runtimeNode: join(root, 'engine', 'runtime', 'node', 'bin', 'node'),
    host: join(root, 'engine', 'host.cjs'),
  }
}

export function runtimeAvailable(root) {
  return existsSync(enginePaths(root).runtimeNode)
}

class EngineHost {
  constructor(child) {
    this.child = child
    this.pending = new Map()
    this.nextId = 1
    this.stderr = ''
    this.protocolViolations = []
    this.exited = false

    this.lines = createInterface({ input: child.stdout })
    this.lines.on('line', (line) => {
      if (!line.trim()) return
      let message
      try {
        message = JSON.parse(line)
      } catch {
        this.protocolViolations.push(line)
        return
      }
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      if (message.ok) entry.resolve(message.result)
      else entry.reject(Object.assign(new Error(message.error.message), { code: message.error.code }))
    })

    child.stderr.on('data', (chunk) => {
      this.stderr += chunk
    })
    child.on('exit', (code, signal) => {
      this.exited = true
      for (const entry of this.pending.values()) {
        entry.reject(new Error(`engine exited with ${code ?? signal}`))
      }
      this.pending.clear()
    })
  }

  call(op, args = {}, timeoutMs = OP_TIMEOUT_MS) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`timeout: ${op}`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value) },
        reject: (error) => { clearTimeout(timer); reject(error) },
      })
      this.child.stdin.write(`${JSON.stringify({ id, op, args })}\n`)
    })
  }

  async waitForExit(timeoutMs = 5_000) {
    if (this.exited) return
    await Promise.race([
      new Promise((resolve) => this.child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ])
  }

  async stop({ shutdown = true } = {}) {
    if (!this.exited && shutdown) {
      try {
        await this.call('shutdown', {}, 5_000)
      } catch {
        // The host may already be gone.
      }
    }
    await this.waitForExit(2_000)
    if (!this.exited) {
      this.child.kill('SIGKILL')
      await this.waitForExit(2_000)
    }
    this.lines.close()
  }
}

export async function startHost(root, profileDir, { init = true } = {}) {
  const { runtimeNode, host } = enginePaths(root)
  const child = spawn(runtimeNode, [host], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'production' },
  })
  const engine = new EngineHost(child)
  if (init) await engine.call('init', { profileDir }, 60_000)
  return engine
}

export function assertCleanProtocol(engine) {
  if (engine.protocolViolations.length) {
    throw new Error(`non-protocol stdout: ${engine.protocolViolations.join(' | ')}`)
  }
}
