
# NetFlow Hotspot Manager

NetFlow is a local Windows Mobile Hotspot dashboard. It monitors local network and hotspot adapter counters, lists observed clients, and can block a client's current IP or apply a Windows QoS download throttle. The simulator is separate and does not change your network.

## Requirements

- Windows 10 or 11 with Mobile Hotspot enabled.
- Node.js 20.19 or newer.
- PowerShell 5.1.
- Administrator approval for Windows Firewall and QoS changes. Starting or stopping Mobile Hotspot requires the API to run as Administrator.

## Run locally

Open PowerShell in this folder and run:

```powershell
npm install
npm run dev
```

Open the Vite URL printed in the terminal, usually `http://localhost:5173/`. The API listens on `127.0.0.1:3001`; keep it local and do not expose it to an untrusted network.

To start or stop Mobile Hotspot, open PowerShell with **Run as Administrator** before running `npm run dev`. Firewall and download-throttle actions can request Administrator approval when you apply them.

## Connected devices and blocking

Open **Connected Devices** to see clients reported by Windows Mobile Hotspot and entries observed in the hotspot adapter's neighbor cache. Use the ban icon to add a current-IP firewall block. Windows may ask for Administrator approval.

Windows-confirmed clients can be blocked when they have a current IPv4 address. A neighbor-cache-only hotspot entry can also be blocked after an extra confirmation; its association is unconfirmed and its cached IP may be stale. Verify the displayed IP and MAC before proceeding.

Blocks apply only to the current IPv4 address on the hotspot adapter. They do not disconnect Wi-Fi or prevent reconnection, and a changed IP can bypass the rule. Use **Blocked Devices → Unblock IP** to remove a saved NetFlow firewall rule.

## Download limits

In **Device Management**, set a download limit in Mbps and choose **Apply throttle**. This creates a Windows QoS policy matching traffic sent from this PC to the client's IP (download direction only). It does not limit client uploads, enforce data quotas, or provide per-client byte counters. Windows stores the policy in `ActiveStore`, so it may not persist through a reboot.

## Monitoring and simulator

Monitoring reads local interface counters and Windows Mobile Hotspot status. Device discovery uses Windows hotspot clients and the local neighbor cache; it does not scan or probe the subnet. If real measurements are unavailable, the dashboard labels sample values as **DEMO MODE**. Device controls are not applied in demo mode.

The simulator is a browser-only mathematical model. Its controls do not generate network traffic or apply Windows Firewall or QoS changes.

## Troubleshooting

- If the API is offline, stop the current process with `Ctrl+C` and run `npm run dev` again.
- If an action needs elevation, approve the Windows prompt. Canceling it leaves the rule or limit unchanged.
- Blocking requires a current client IPv4 address and an active hotspot adapter. Neighbor-cache entries can be stale.
- Check **Settings** for the monitoring mode, hotspot status, adapter, and capability details.
