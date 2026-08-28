# Claude Code Workspace Instructions

## Current Local Fix

Claude Code in VS Code was stuck on 2026-08-22. The stale Claude Code helper was safely stopped, and the stalled `higgsfield` MCP server was disabled in the user Claude local settings.

Known proof:

- User Claude settings backup:
  `/Users/christinacabral/.claude/settings.local.json.bak-codex-20260822-222937`
- User Claude local settings now disable:
  `carl-mcp`, `higgsfield`
- Project Claude settings live at:
  `.claude/settings.local.json`
- VS Code workspace settings live at:
  `.vscode/settings.json`

## Operating Boundary

Stay creator-safe on Christina's Mac.

Allowed:

- Normal workspace code edits
- Read-only diagnostics
- Local dev server and build/test commands
- VS Code and Claude Code workspace settings

Do not do:

- Bypass/default unsafe mode
- Remote-admin takeover
- SSH credential setup or credential export
- `sudo`, firewall, LaunchAgent, system security, or VPN changes
- Secrets, `.env`, tokens, or plaintext auth handling
- Destructive delete/reset/overwrite commands
- Deploys, pushes, payments, or cloud spend without explicit owner approval

## If Claude Code Gets Stuck Again

1. Check the active Claude Code helper process.
2. Check VS Code Claude logs for repeated MCP, DNS, or API timeouts.
3. Disable only the specific stalled MCP server, after making a timestamped backup.
4. Restart only the stuck Claude Code helper or reload the VS Code window.
5. Record proof before calling it done.

## Safe Continue Message

```text
Continue from the fresh VS Code Claude Code session. Higgsfield MCP is disabled because it was stalling startup. Stay creator-safe: no bypass mode, no remote-admin, no sudo/system changes, no secrets, no destructive commands. Diagnose first, make the smallest safe fix, and show proof.
```
