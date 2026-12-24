/** Seats Claude through the `claude` command, with the sign-in it already has. No tools, no project files, no memory. */

import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import type { Provider, Role } from "../seat.js"

const MODELS: Record<Role, string> = {
  director: "sonnet", architect: "sonnet", actor: "sonnet", narrator: "sonnet", warden: "haiku", chronicler: "haiku", faction: "haiku",
}

export function claudeCli(options: { command?: string; models?: Partial<Record<Role, string>> } = {}): Provider {
  const models = { ...MODELS, ...options.models }
  return call => new Promise((resolve, reject) => {
    const args = [
      "-p", "--output-format", "json", "--model", models[call.role], "--system-prompt", call.system, "--json-schema", JSON.stringify(call.schema),
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
    ]
    const child = spawn(options.command ?? "claude", args, { cwd: tmpdir(), signal: call.signal, stdio: ["pipe", "pipe", "pipe"] })
    let out = ""
    let err = ""
    child.stdout.setEncoding("utf8").on("data", (s: string) => { out += s })
    child.stderr.setEncoding("utf8").on("data", (s: string) => { err += s })
    child.on("error", reject)
    child.on("close", code => {
      try {
        const r = JSON.parse(out) as { is_error?: boolean; result?: string; structured_output?: unknown; total_cost_usd?: number; usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } }
        if (r.is_error) return reject(new Error(r.result ?? "the claude command failed"))
        const u = r.usage ?? {}
        resolve({
          value: r.structured_output ?? JSON.parse(r.result ?? ""),
          usage: {
            model: models[call.role], usd: r.total_cost_usd ?? null, outputTokens: u.output_tokens ?? 0,
            inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
          },
        })
      } catch { reject(new Error(`the claude command gave no answer (exit ${code}): ${(err || out).slice(0, 300)}`)) }
    })
    child.stdin.on("error", () => undefined).end(call.user)
  })
}
