/**
 * Seats Claude through the `claude` command, with the sign-in it already has. No tools, no project files, no memory, and
 * none of the instructions, skills or output style of whoever runs it.
 */

import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import type { Provider, Role } from "../seat.js"

const MODELS: Record<Role, string> = {
  director: "sonnet", architect: "sonnet", actor: "sonnet", cast: "sonnet", recall: "haiku", narrator: "sonnet", warden: "haiku", chronicler: "haiku", faction: "haiku",
}

type Effort = "low" | "medium" | "high"
/** The efforts of `DEFAULT_SEATS` in `anthropic.ts`, which is not imported here: it needs the SDK. */
const EFFORTS: Record<Role, Effort> = {
  director: "medium", architect: "medium", actor: "low", cast: "low", recall: "medium", narrator: "low", warden: "low", chronicler: "low", faction: "low",
}

export function claudeCli(options: { command?: string; models?: Partial<Record<Role, string>>; efforts?: Partial<Record<Role, Effort>> } = {}): Provider {
  const models = { ...MODELS, ...options.models }
  const efforts = { ...EFFORTS, ...options.efforts }
  return call => new Promise((resolve, reject) => {
    const args = [
      "-p", "--output-format", "json", "--model", models[call.role], "--system-prompt", call.system, "--json-schema", JSON.stringify(call.schema),
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
      "--safe-mode", "--no-chrome", "--permission-mode", "default", "--disable-slash-commands", "--settings", JSON.stringify({ outputStyle: "default" }),
      "--effort", efforts[call.role],
    ]
    const child = spawn(options.command ?? "claude", args, { cwd: tmpdir(), signal: call.signal, stdio: ["pipe", "pipe", "pipe"] })
    let out = ""
    let err = ""
    child.stdout.setEncoding("utf8").on("data", (s: string) => { out += s })
    child.stderr.setEncoding("utf8").on("data", (s: string) => { err += s })
    child.on("error", reject)
    child.on("close", code => {
      try {
        // The command can print other lines before its answer.
        const r = JSON.parse(out.slice(Math.max(0, out.search(/^\{"/m)))) as { duration_api_ms?: number; is_error?: boolean; result?: string; structured_output?: unknown; total_cost_usd?: number; usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } }
        if (r.is_error) return reject(new Error(r.result ?? "the claude command failed"))
        const u = r.usage ?? {}
        resolve({
          value: r.structured_output ?? JSON.parse(r.result ?? ""),
          usage: {
            ...(r.duration_api_ms === undefined ? {} : { apiMs: r.duration_api_ms }),
            model: models[call.role], usd: r.total_cost_usd ?? null, outputTokens: u.output_tokens ?? 0,
            inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
          },
        })
      } catch { reject(new Error(`the claude command gave no answer (exit ${code}): ${(err || out).slice(0, 300)}`)) }
    })
    child.stdin.on("error", () => undefined).end(call.user)
  })
}
