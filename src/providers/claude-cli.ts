/**
 * Seats Claude through the `claude` command, with the sign-in it already has. No tools, no project files, no memory, and
 * none of the instructions, skills or output style of whoever runs it.
 */

import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import type { Provider, Role } from "../seat.js"

const MODELS: Record<Role, string> = {
  director: "sonnet", solo: "sonnet", architect: "sonnet", actor: "sonnet", cast: "sonnet", narrator: "sonnet", warden: "haiku", chronicler: "haiku", faction: "haiku",
}

type Effort = "low" | "medium" | "high"
/** The efforts of `DEFAULT_SEATS` in `anthropic.ts`, which is not imported here: it needs the SDK. */
const EFFORTS: Record<Role, Effort> = {
  director: "low", solo: "low", architect: "medium", actor: "low", cast: "low", narrator: "low", warden: "low", chronicler: "low", faction: "low",
}

export function claudeCli(options: { command?: string; models?: Partial<Record<Role, string>>; efforts?: Partial<Record<Role, Effort>> } = {}): Provider {
  const models = { ...MODELS, ...options.models }
  const efforts = { ...EFFORTS, ...options.efforts }
  return call => new Promise((resolve, reject) => {
    const args = [
      "-p", ...(call.onText === undefined ? ["--output-format", "json"] : ["--output-format", "stream-json", "--include-partial-messages", "--verbose"]), "--model", models[call.role], "--system-prompt", call.system, "--json-schema", JSON.stringify(call.schema),
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
      "--safe-mode", "--no-chrome", "--permission-mode", "default", "--disable-slash-commands", "--settings", JSON.stringify({ outputStyle: "default" }),
      "--effort", efforts[call.role],
    ]
    const child = spawn(options.command ?? "claude", args, { cwd: tmpdir(), signal: call.signal, stdio: ["pipe", "pipe", "pipe"] })
    let out = ""
    let err = ""
    child.stdout.setEncoding("utf8").on("data", (s: string) => { out += s; if (call.onText !== undefined) out = follow(out) })
    child.stderr.setEncoding("utf8").on("data", (s: string) => { err += s })
    /** Takes the whole lines off a stream and gives on what they add to the answer. What is left is the last line, or the result. */
    let soFar = ""
    let result = ""
    const follow = (text: string): string => {
      const lines = text.split("\n")
      const rest = lines.pop()!
      for (const l of lines) {
        let e: { type?: string; event?: { type?: string; content_block?: { type?: string }; delta?: { type?: string; partial_json?: string } } }
        try { e = JSON.parse(l) } catch { continue }
        if (e.type === "result") result = l
        // The answer is the input of the one tool there is. A new one starts it over.
        else if (e.event?.type === "content_block_start" && e.event.content_block?.type === "tool_use") call.onText!(soFar = "")
        else if (e.event?.delta?.type === "input_json_delta") call.onText!(soFar += e.event.delta.partial_json ?? "")
      }
      return rest
    }
    child.on("error", reject)
    child.on("close", code => {
      if (result !== "") out = result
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
