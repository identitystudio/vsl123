# Coding VPN Runbook

Date: 2026-08-22
Machine: Christina Mac

## Current State

Tailscale is installed but currently stopped:

```text
Tailscale is stopped.
WantRunning: false
```

Tailscale prefs are otherwise set correctly for coding LAN access:

```text
ExitNodeAllowLANAccess: true
ShieldsUp: false
RouteAll: false
```

The Wi-Fi/LAN route to Hunter Mac is correct:

```text
route to 192.168.1.174 -> interface en0
```

Leaf and Astrill are active, and the default route is currently a VPN tunnel:

```text
default route -> utun8
LeafTunnel active
Astrill active
```

## Meaning

Wi-Fi SSH on the local LAN is good.

The coding VPN lane is not fully green because Tailscale is stopped. If Hunter/Yiwu/Seattle need tailnet command paths, Tailscale must be running.

Leaf/Astrill may own the default internet route. That is separate from local Wi-Fi LAN access, which is already fixed.

## Safe Owner-Hand Fix

Use the Tailscale menu bar app:

1. Open Tailscale.
2. Turn Tailscale on.
3. Keep LAN access enabled.
4. Keep Shields Up off.
5. If using a Mullvad/Seattle exit node, confirm LAN access remains enabled.

## Proof Commands

```bash
/Applications/Tailscale.app/Contents/MacOS/Tailscale status
/Applications/Tailscale.app/Contents/MacOS/Tailscale debug prefs | grep -iE 'WantRunning|ExitNodeAllowLANAccess|ShieldsUp|ExitNodeID|RouteAll'
route -n get 192.168.1.174
nc -vz -G 3 192.168.1.2 22
nc -vz -G 3 100.117.213.87 22
```

Green target:

```text
WantRunning: true
ExitNodeAllowLANAccess: true
ShieldsUp: false
LAN route to Hunter uses en0
Wi-Fi SSH 192.168.1.2:22 succeeds
Tailnet SSH 100.117.213.87:22 succeeds
```
