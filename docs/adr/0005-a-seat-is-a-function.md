# A seat is a function, and the library ships no model it depends on

A seat is filled by a function from a prompt and a JSON schema to an answer, so a Claude model, the `claude` command, files or a test script can sit in it, one seat at a time if the host likes. `zod` is the only hard dependency and `@anthropic-ai/sdk` an optional peer, so `src/index.ts` never imports it. 0.6 also shipped a Google provider, an MCP server and skills, which 1.0 drops. Why they were dropped one by one is not recorded.

Source: [README.md](../../README.md), [AGENT.md](../../AGENT.md), [CHANGELOG.md](../../CHANGELOG.md) (1.0.0-alpha.0), commit `48f9783`, 2026-12-24.
