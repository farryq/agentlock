# agentlock

[![npm version](https://img.shields.io/npm/v/@farryq/agentlock.svg)](https://www.npmjs.com/package/@farryq/agentlock)
[![CI](https://github.com/farryq/agentlock/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/agentlock/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency **AI Agent integrity lockfile CLI** — pin CRLF-normalized SHA-256 hashes of `CLAUDE.md`/`AGENTS.md`/`SKILL.md`, prompt templates, `mcp.json`, and tool JSON Schemas into `agent.lock.json` to catch silent drift, MCP rug-pulls, and prompt tampering in CI.

## Quick Start

```bash
# Pin all AI Agent assets into agent.lock.json
npx @farryq/agentlock init

# Verify in CI (exits 1 if any rule/prompt/MCP/schema drifted or was added/removed)
npx @farryq/agentlock verify --ci --markdown

# Install a local pre-commit hook to catch silent drift before pushing
npx @farryq/agentlock --init-hook

# Run built-in tamper-detection demo
npx @farryq/agentlock --demo
```

## GitHub Actions

```yaml
- uses: farryq/agentlock@v0.4.0
  with:
    directory: .
    lockfile: agent.lock.json
    markdown-summary: "true"
```

## License

MIT © farryq
