# Claude Code + VS Code Fix

Date: 2026-08-22
Machine: Christina Mac
Scope: VS Code Claude Code extension and local Claude settings

## Status

Claude Code was stuck in VS Code. The stale Claude Code helper process was safely stopped, then VS Code respawned Claude Code.

The `Error: Claude Code process exited with code 143` message was expected from the safe stop. Code `143` means the helper received `SIGTERM`; it was not a new crash.

## Fix Applied

- Backed up local Claude settings:
  `/Users/christinacabral/.claude/settings.local.json.bak-codex-20260822-222937`
- Updated:
  `/Users/christinacabral/.claude/settings.local.json`
- Disabled stalled MCP server:
  `higgsfield`
- Existing disabled server kept:
  `carl-mcp`

Current disabled MCP list:

```json
["carl-mcp", "higgsfield"]
```

## Evidence

- Claude settings JSON parsed successfully after edit.
- Claude Code helper respawned after the stuck process was stopped.
- Logs showed repeated 30-second stalls from MCP server `higgsfield`.
- Network to `https://api.anthropic.com` resolved and returned HTTP response.

## Safe Next Step In VS Code

1. Reload the VS Code window.
2. Open the Claude Code panel again.
3. Continue from a fresh Claude Code session.

## Boundary

Do not enable bypass/default unsafe mode, remote-admin control, sudo/system changes, credential export, firewall changes, deploys, destructive commands, or plaintext secret handling.

Safe instruction to Claude/Noah:

```text
Continue from the fresh VS Code Claude Code session. Higgsfield MCP is disabled because it was stalling startup. Stay creator-safe: no bypass mode, no remote-admin, no sudo/system changes, no secrets, no destructive commands. Diagnose first, make the smallest safe fix, and show proof.
```
