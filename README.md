# NetFlow Hotspot Manager

NetFlow Hotspot Manager is a local-only Windows network operations dashboard for a Windows Mobile Hotspot. It shows live interface telemetry, passively inventories clients, starts and stops the hotspot, pauses or blocks a client's current IP with Windows Firewall, applies a per-client download limit with Windows QoS, stores history in SQLite, and includes a separate congestion simulator.

Windows Firewall and per-client download-throttle actions can request Administrator approval when needed. Hotspot start/stop still requires running the API with Administrator rights. Demo mode does not apply real device controls.

## Requirements

- Windows 10 or Windows 11 with the Mobile Hotspot feature.
- Node.js 20.19 or newer.
- PowerShell 5.1 and the built-in Windows Firewall and QoS cmdlets for client controls.
- An active Internet connection profile before the hotspot can be started.
- For real management: run the terminal as Administrator.

## Run locally

From PowerShell in this folder:

```powershell
npm install
npm run dev
```

Open the Vite URL shown in the terminal, usually `http://localhost:5173/`. The API listens only on `127.0.0.1:3001` and is reached through the Vite proxy. Do not expose the development server or API to the Internet or an untrusted network.

For hotspot start/stop, open PowerShell with **Run as Administrator**, change to this folder, and run `npm run dev`. For firewall block/unblock and download throttling, the app requests Administrator approval when you apply the action if the API is not already elevated.

For separate frontend-only development, run `npm run server` and `npm run dev:vite` in two terminals. Press `Ctrl+C` to stop the processes.

## Measurement modes

`NETFLOW_MODE=auto` (the default) attempts to read this computer's active network-interface counters, the local default gateway, the OS ARP cache, and Windows Mobile Hotspot clients. If local measurements cannot be read, the dashboard switches to `DEMO MODE` and explains why. Set `NETFLOW_MODE=demo` to force sample values.

Sample values are always labeled `DEMO MODE` and are never presented as real measurements. The simulator is also clearly identified as a mathematical model.

Local throughput measures this computer's network adapter, not the ISP plan's full bandwidth. Interface utilization appears only when Windows reports a link speed. Latency uses one low-rate ping to the detected private gateway; a gateway that blocks ICMP is reported as unavailable rather than as packet loss. A small DNS lookup checks name resolution periodically.

## Hotspot control

The dashboard can start and stop the Windows Mobile Hotspot through the Windows Runtime `NetworkOperatorTetheringManager` API. The action requires explicit confirmation, an active Internet connection profile, and Administrator rights. Stopping the hotspot disconnects its clients. Existing Windows hotspot settings are retained; NetFlow does not display or manage the hotspot password.

Windows Mobile Hotspot does not expose per-client live throughput counters. NetFlow can read interface totals and the client list, but it cannot measure each client's current upload or download rate from that API alone. Per-device traffic accounting is reported as unavailable.

## Device inventory

Device discovery reads the local ARP/neighbor cache and, if configured, read-only OpenWrt DHCP leases. It does not scan or probe the subnet. ARP entries are labeled as observed cache entries, not guaranteed active Wi-Fi associations.

Windows Runtime hotspot client records provide the confirmed hotspot-client list and best-effort host names. Pause and throttle actions require a confirmed hotspot client with a current IPv4 address. Block can also target a current IPv4 address found in the hotspot adapter's neighbor cache, but it requires an extra confirmation because the association is unconfirmed and the entry may be stale. Device MAC aliases are stored locally and are not device renames on the router.

## Pause and block

`Pause` and `Block` both create an inbound and outbound Windows Firewall rule for the client's current IPv4 address on the hotspot adapter. The rule is tagged with a NetFlow group and a per-device rule token. `Resume` or `Unblock` removes those rules. Blocking a neighbor-cache-only entry requires explicit confirmation and may block a different device if Windows' cached IP-to-MAC mapping is stale.

This is not Wi-Fi admission control:

- It does not prevent the client from associating with the hotspot.
- It blocks traffic for one IP address only.
- A DHCP address change or reconnection can bypass the rule.
- Firewall rules for an old address are not automatically moved to a new address.
- Windows Firewall and QoS actions request Administrator approval when the API is not elevated.

The pause and blocked states therefore describe the state of the NetFlow IP rule, not a permanent device ban.

## Download limits

The download limit uses a Windows QoS policy created with `New-NetQosPolicy`, an IP destination prefix of `<client-ip>/32`, and `ThrottleRateActionBitsPerSecond`. The policy is stored in `ActiveStore`, which is non-persistent and may need to be reapplied after a reboot or QoS service restart.

This control shapes traffic leaving this computer toward that client IP, so it applies to the client's download direction. It does not control client upload traffic. It is also IP-based, so a changed client address requires a new limit.

Windows Mobile Hotspot does not provide per-client byte counters, quotas, remaining-data calculations, schedules, or priority scheduling. NetFlow does not pretend to offer those features. The QoS page explains the separate, currently unavailable priority-QoS capability. When available, download throttling is managed from Device Management.

## Optional router configuration

Copy the example file and edit it locally:

```powershell
Copy-Item .env.example .env
```

Keep `.env` private. Router credentials are read only by the backend and are never sent to the browser. The OpenWrt adapter requires a read-only account, a private IPv4 address, and HTTPS. SNMP support is limited to read-only v2c identity and interface-counter reads on a private IPv4 address. Configure the router's read-only community and interface index. Capabilities are reported only after a successful response.

Current router integrations are read-only and do not provide a safe ACL adapter for pause, block, or QoS. NetFlow does not use deauthentication, flooding, or other disruptive traffic.

## Local data and security

History, local device aliases, paused/blocked rules, and download limits are tracked in `data/netflow.sqlite`. Set `NETFLOW_DATA_DIR` to use a different local folder. The API binds only to `127.0.0.1`, issues an HttpOnly SameSite session cookie, requires that session for data routes and WebSockets, and has no CORS or public-listen configuration.

The default gateway address is hidden from browser payloads. Client IP and MAC addresses are shown in the local dashboard because they are needed to identify and manage devices; they are not sent to a remote service. Treat access to the local browser session as sensitive, and do not expose the development server or API to an untrusted network.

## Simulator

The Simulator page is independent from real monitoring. It generates traffic only inside the browser's mathematical model and never sends test traffic to the Wi-Fi network, Windows Firewall, or Windows QoS. Its Start, Pause, and Reset controls affect only the simulation charts.
