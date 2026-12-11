import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import net from 'node:net';

const execFileAsync = promisify(execFile);

export interface HotspotClient {
  mac: string;
  name: string | null;
  ip: string | null;
}

export interface HotspotNeighbor {
  mac: string;
  ip: string;
  state: string;
}

export interface HotspotAdapter {
  name: string;
  description: string;
  status: string;
  interfaceIndex: number;
  ip: string | null;
  prefixLength: number | null;
  receivedBytes: number | null;
  sentBytes: number | null;
  neighbors: HotspotNeighbor[];
}

export interface WindowsHotspotSnapshot {
  available: boolean;
  state: string;
  isAdministrator: boolean;
  adapter: HotspotAdapter | null;
  clients: HotspotClient[];
  reason: string;
}

export interface HotspotControlResult {
  ok: boolean;
  state: string;
  reason: string;
  isAdministrator: boolean;
}

const INSPECT_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false
$OutputEncoding = [Console]::OutputEncoding
$adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object {
  $_.InterfaceDescription -like 'Microsoft Wi-Fi Direct Virtual Adapter*'
})
$interfaces = @()
foreach ($adapter in $adapters) {
  $address = Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
  $stats = Get-NetAdapterStatistics -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq $adapter.Name } | Select-Object -First 1
  $neighbors = @(Get-NetNeighbor -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
      $_.State -ne 'Unreachable' -and
      $_.LinkLayerAddress -match '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$'
    } | ForEach-Object {
      [pscustomobject]@{
        ip = $_.IPAddress
        mac = ($_.LinkLayerAddress -replace '-', ':').ToLowerInvariant()
        state = [string]$_.State
      }
    })
  $interfaces += [pscustomobject]@{
    name = $adapter.Name
    description = $adapter.InterfaceDescription
    status = [string]$adapter.Status
    interfaceIndex = [int]$adapter.ifIndex
    ip = if ($address) { [string]$address.IPAddress } else { $null }
    prefixLength = if ($address) { [int]$address.PrefixLength } else { $null }
    receivedBytes = if ($stats) { [double]$stats.ReceivedBytes } else { $null }
    sentBytes = if ($stats) { [double]$stats.SentBytes } else { $null }
    neighbors = $neighbors
  }
}

$state = 'Unavailable'
$clients = @()
$apiReason = $null
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $profile = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType=WindowsRuntime]::GetInternetConnectionProfile()
  if ($profile) {
    $manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType=WindowsRuntime]::CreateFromConnectionProfile($profile)
    $state = [string]$manager.TetheringOperationalState
    $clientRows = @()
    foreach ($client in $manager.GetTetheringClients()) {
      $hostNames = @()
      foreach ($clientHost in $client.HostNames) {
        if ($clientHost.DisplayName) { $hostNames += [string]$clientHost.DisplayName }
      }
      $clientRows += [pscustomobject]@{
        mac = ([string]$client.MacAddress -replace '-', ':').ToLowerInvariant()
        name = if ($hostNames.Count -gt 0) { $hostNames -join ', ' } else { $null }
      }
    }
    $clients = $clientRows
  } else {
    $apiReason = 'Windows has no active Internet connection profile for the Mobile Hotspot API.'
  }
} catch {
  $apiReason = $_.Exception.Message
}

$isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
[pscustomobject]@{
  state = $state
  isAdministrator = $isAdministrator
  interfaces = $interfaces
  clients = $clients
  apiReason = $apiReason
} | ConvertTo-Json -Compress -Depth 6
`;

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return rows.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item));
}

function normalizeMac(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const mac = value.replaceAll('-', ':').toLowerCase();
  if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac) || mac === '00:00:00:00:00:00') return null;
  if ((Number.parseInt(mac.slice(0, 2), 16) & 1) !== 0) return null;
  return mac;
}

function sameSubnet(address: string, localAddress: string | null, prefixLength: number | null): boolean {
  if (!localAddress || prefixLength === null || prefixLength < 1 || prefixLength > 30) return false;
  const addressNumber = address.split('.').reduce((value, octet) => ((value << 8) | Number(octet)) >>> 0, 0);
  const localNumber = localAddress.split('.').reduce((value, octet) => ((value << 8) | Number(octet)) >>> 0, 0);
  const mask = (0xffffffff << (32 - prefixLength)) >>> 0;
  return (addressNumber & mask) === (localNumber & mask);
}

function unavailable(reason: string): WindowsHotspotSnapshot {
  return {
    available: false,
    state: 'Unavailable',
    isAdministrator: false,
    adapter: null,
    clients: [],
    reason,
  };
}

export async function inspectWindowsHotspot(): Promise<WindowsHotspotSnapshot> {
  if (process.platform !== 'win32') {
    return unavailable('Windows Mobile Hotspot integration is available only on Windows.');
  }

  const encodedScript = Buffer.from(INSPECT_SCRIPT, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    encodedScript,
  ], {
    timeout: 8000,
    windowsHide: true,
    maxBuffer: 512 * 1024,
  });

  let result: {
    state?: string;
    isAdministrator?: boolean;
    interfaces?: Record<string, unknown> | Record<string, unknown>[];
    clients?: Record<string, unknown> | Record<string, unknown>[];
    apiReason?: string | null;
  };
  try {
    result = JSON.parse(stdout.trim());
  } catch {
    throw new Error('Windows Mobile Hotspot returned unreadable telemetry.');
  }

  const adapters = asRecordArray(result.interfaces).map((item) => {
    const ip = typeof item.ip === 'string' && net.isIP(item.ip) === 4 ? item.ip : null;
    const prefixLength = Number.isInteger(Number(item.prefixLength)) ? Number(item.prefixLength) : null;
    const neighbors = asRecordArray(item.neighbors).flatMap((neighbor) => {
      const mac = normalizeMac(neighbor.mac);
      const address = typeof neighbor.ip === 'string' && net.isIP(neighbor.ip) === 4 ? neighbor.ip : null;
      if (!mac || !address || address === ip || !sameSubnet(address, ip, prefixLength)) return [];
      return [{ mac, ip: address, state: String(neighbor.state || 'Unknown') }];
    });

    return {
      name: String(item.name || 'Wi-Fi Direct adapter'),
      description: String(item.description || 'Microsoft Wi-Fi Direct Virtual Adapter'),
      status: String(item.status || 'Unknown'),
      interfaceIndex: Number(item.interfaceIndex) || 0,
      ip,
      prefixLength,
      receivedBytes: item.receivedBytes !== null && item.receivedBytes !== undefined && Number.isFinite(Number(item.receivedBytes))
        ? Number(item.receivedBytes)
        : null,
      sentBytes: item.sentBytes !== null && item.sentBytes !== undefined && Number.isFinite(Number(item.sentBytes))
        ? Number(item.sentBytes)
        : null,
      neighbors,
    } satisfies HotspotAdapter;
  });

  const adapter = adapters.find((item) => item.status === 'Up' && item.ip) || adapters.find((item) => item.ip) || null;
  const neighborsByMac = new Map((adapter?.neighbors || []).map((neighbor) => [neighbor.mac, neighbor.ip]));
  const clients = asRecordArray(result.clients).flatMap((item) => {
    const mac = normalizeMac(item.mac);
    if (!mac) return [];
    return [{
      mac,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 128) : null,
      ip: neighborsByMac.get(mac) || null,
    }];
  });

  const state = String(result.state || 'Unavailable');
  return {
    available: state !== 'Unavailable',
    state,
    isAdministrator: result.isAdministrator === true,
    adapter,
    clients,
    reason: state === 'Unavailable'
      ? String(result.apiReason || 'Windows did not provide Mobile Hotspot status.')
      : 'State and tethered clients are read from the Windows Mobile Hotspot API. Neighbor-table addresses are supplementary and may be stale.',
  };
}

const HOTSPOT_CONTROL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$result = [ordered]@{ ok = $false; state = 'Unknown'; reason = $null; isAdministrator = $false }
try {
  $result.isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.IsGenericMethod -and
    $_.GetGenericArguments().Length -eq 1 -and
    $_.GetParameters().Length -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation__GENERIC_TICK__1'
  } | Select-Object -First 1)
  if (-not $asTask) { throw 'Windows Runtime async support is unavailable.' }
  function Await-Operation([object]$operation, [Type]$resultType) {
    $method = $asTask.MakeGenericMethod($resultType)
    $task = $method.Invoke($null, @($operation))
    $task.Wait(-1) | Out-Null
    $task.Result
  }
  $profile = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType=WindowsRuntime]::GetInternetConnectionProfile()
  if (-not $profile) { throw 'Windows has no active Internet connection profile for the Mobile Hotspot API.' }
  $manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType=WindowsRuntime]::CreateFromConnectionProfile($profile)
  $operation = if (__ENABLE__) { $manager.StartTetheringAsync() } else { $manager.StopTetheringAsync() }
  $operationResult = Await-Operation $operation ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult, Windows.Networking.NetworkOperators, ContentType=WindowsRuntime])
  $result.state = [string]$manager.TetheringOperationalState
  $status = [string]$operationResult.Status
  $result.ok = $status -eq 'Success'
  $result.reason = if ($operationResult.AdditionalErrorMessage) { [string]$operationResult.AdditionalErrorMessage } else { $status }
} catch {
  $result.reason = $_.Exception.Message
  if ($_.Exception.InnerException) { $result.reason = $_.Exception.InnerException.Message }
}
[pscustomobject]$result | ConvertTo-Json -Compress
`;

export async function setWindowsHotspotState(enable: boolean): Promise<HotspotControlResult> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      state: 'Unavailable',
      reason: 'Windows Mobile Hotspot control is available only on Windows.',
      isAdministrator: false,
    };
  }

  const script = HOTSPOT_CONTROL_SCRIPT
    .replace('__ENABLE__', enable ? '$true' : '$false')
    .replace('__GENERIC_TICK__', String.fromCharCode(96));
  const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
  let stdout: string;
  try {
    const result = await execFileAsync('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      encodedScript,
    ], {
      timeout: 30000,
      windowsHide: true,
      maxBuffer: 256 * 1024,
    });
    stdout = result.stdout;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Windows Mobile Hotspot command failed.';
    throw new Error(`Windows Mobile Hotspot control failed: ${message}`);
  }

  let parsed: {
    ok?: boolean;
    state?: string;
    reason?: string | null;
    isAdministrator?: boolean;
  };
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    throw new Error('Windows Mobile Hotspot control returned unreadable output.');
  }

  return {
    ok: parsed.ok === true,
    state: String(parsed.state || 'Unknown'),
    reason: String(parsed.reason || (parsed.ok === true ? 'Success' : 'Windows did not change the hotspot state.')),
    isAdministrator: parsed.isAdministrator === true,
  };
}

function quotePowerShell(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function runAsAdministrator(script: string, actionLabel: string): Promise<void> {
  const encodedScript = Buffer.from(`
try {
${script}
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`, 'utf16le').toString('base64');
  const launcherScript = `
$ErrorActionPreference = 'Stop'
$process = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList @(
  '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', '${encodedScript}'
)
if ($process.ExitCode -ne 0) { throw '${actionLabel} elevated command failed (exit code ' + $process.ExitCode + ').' }
`;
  const encodedLauncher = Buffer.from(launcherScript, 'utf16le').toString('base64');
  try {
    await execFileAsync('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      encodedLauncher,
    ], {
      timeout: 300000,
      windowsHide: true,
      maxBuffer: 128 * 1024,
    });
  } catch (error) {
    const stderr = error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
      ? error.stderr.trim()
      : '';
    const message = stderr || (error instanceof Error ? error.message : `${actionLabel} command failed.`);
    if (/cancel|canceled|cancelled/i.test(message)) {
      throw new Error(`${actionLabel} was not changed because the Administrator approval was canceled.`);
    }
    throw new Error(`${actionLabel} elevated change failed: ${message}`);
  }
}

async function runElevatedPowerShell(script: string, actionLabel: string, allowElevation = false): Promise<void> {
  const commandScript = `
try {
${script}
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;
  const encodedScript = Buffer.from(commandScript, 'utf16le').toString('base64');
  try {
    await execFileAsync('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      encodedScript,
    ], {
      timeout: 30000,
      windowsHide: true,
      maxBuffer: 128 * 1024,
    });
  } catch (error) {
    const stderr = error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
      ? error.stderr.trim()
      : '';
    const message = stderr || (error instanceof Error ? error.message : `${actionLabel} command failed.`);
    if (/access is denied|access denied|administrator|elevation/i.test(message)) {
      if (allowElevation) {
        await runAsAdministrator(script, actionLabel);
        return;
      }
      throw new Error(`${actionLabel} changes require running the local API as Administrator.`);
    }
    throw new Error(`${actionLabel} change failed: ${message}`);
  }
}

export async function addHotspotIpFirewallBlock(ip: string, interfaceAlias: string, ruleToken: string): Promise<void> {
  if (net.isIP(ip) !== 4 || !/^[a-f0-9]{16,64}$/.test(ruleToken)) {
    throw new Error('Invalid hotspot firewall rule target.');
  }
  const rulePrefix = `NETFLOW-HOTSPOT-${ruleToken}`;
  const safeIp = quotePowerShell(ip);
  const safeAlias = quotePowerShell(interfaceAlias);
  const safeInbound = quotePowerShell(`${rulePrefix}-IN`);
  const safeOutbound = quotePowerShell(`${rulePrefix}-OUT`);
  const safeGroup = quotePowerShell('NETFLOW HOTSPOT MANAGER');

  await runElevatedPowerShell(`
$ErrorActionPreference = 'Stop'
$isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) { throw 'Administrator elevation is required.' }
$created = @()
try {
  $created += New-NetFirewallRule -DisplayName ${safeInbound} -Group ${safeGroup} -Direction Inbound -Action Block -Profile Any -InterfaceAlias ${safeAlias} -RemoteAddress ${safeIp} -Enabled True -Description 'NetFlow IP-only hotspot block; does not prevent Wi-Fi association.' -ErrorAction Stop
  $created += New-NetFirewallRule -DisplayName ${safeOutbound} -Group ${safeGroup} -Direction Outbound -Action Block -Profile Any -InterfaceAlias ${safeAlias} -RemoteAddress ${safeIp} -Enabled True -Description 'NetFlow IP-only hotspot block; does not prevent Wi-Fi association.' -ErrorAction Stop
} catch {
  foreach ($rule in $created) {
    Get-NetFirewallRule -Name $rule.Name -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  }
  throw
}
`, 'Windows Firewall', true);
}

export async function removeHotspotIpFirewallBlock(ruleToken: string): Promise<void> {
  if (!/^[a-f0-9]{16,64}$/.test(ruleToken)) throw new Error('Invalid hotspot firewall rule target.');
  const rulePrefix = `NETFLOW-HOTSPOT-${ruleToken}`;
  const safeInbound = quotePowerShell(`${rulePrefix}-IN`);
  const safeOutbound = quotePowerShell(`${rulePrefix}-OUT`);
  const safeGroup = quotePowerShell('NETFLOW HOTSPOT MANAGER');

  await runElevatedPowerShell(`
$ErrorActionPreference = 'Stop'
$isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) { throw 'Administrator elevation is required.' }
$rules = @(
  Get-NetFirewallRule -DisplayName ${safeInbound} -ErrorAction SilentlyContinue | Where-Object { $_.Group -eq ${safeGroup} }
  Get-NetFirewallRule -DisplayName ${safeOutbound} -ErrorAction SilentlyContinue | Where-Object { $_.Group -eq ${safeGroup} }
)
if ($rules.Count -gt 0) {
  $rules | Remove-NetFirewallRule -Confirm:$false -ErrorAction Stop
}
`, 'Windows Firewall', true);
}

export async function applyHotspotDownloadThrottle(ip: string, downloadMbps: number, ruleToken: string): Promise<void> {
  if (net.isIP(ip) !== 4) throw new Error('Invalid hotspot QoS target address.');
  if (!/^[a-f0-9]{16,64}$/.test(ruleToken)) throw new Error('Invalid hotspot QoS rule token.');
  if (!Number.isFinite(downloadMbps) || downloadMbps < 0.1 || downloadMbps > 10000) {
    throw new Error('Download limit must be between 0.1 and 10000 Mbps.');
  }

  const bitsPerSecond = Math.round(downloadMbps * 1_000_000);
  const safeName = quotePowerShell(`NETFLOW-HOTSPOT-QOS-${ruleToken}`);
  const safePrefix = quotePowerShell(`${ip}/32`);

  await runElevatedPowerShell(`
$ErrorActionPreference = 'Stop'
$isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) { throw 'Administrator elevation is required.' }
$policyName = ${safeName}
$existing = Get-NetQosPolicy -Name $policyName -PolicyStore ActiveStore -ErrorAction SilentlyContinue
if ($existing) { $existing | Remove-NetQosPolicy -ErrorAction Stop }
New-NetQosPolicy -Name $policyName -IPDstPrefixMatchCondition ${safePrefix} -ThrottleRateActionBitsPerSecond ${bitsPerSecond} -PolicyStore ActiveStore -ErrorAction Stop | Out-Null
`, 'Windows QoS', true);
}

export async function removeHotspotDownloadThrottle(ruleToken: string): Promise<void> {
  if (!/^[a-f0-9]{16,64}$/.test(ruleToken)) throw new Error('Invalid hotspot QoS rule token.');
  const safeName = quotePowerShell(`NETFLOW-HOTSPOT-QOS-${ruleToken}`);

  await runElevatedPowerShell(`
$ErrorActionPreference = 'Stop'
$isAdministrator = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) { throw 'Administrator elevation is required.' }
$policyName = ${safeName}
$existing = Get-NetQosPolicy -Name $policyName -PolicyStore ActiveStore -ErrorAction SilentlyContinue
if ($existing) { $existing | Remove-NetQosPolicy -ErrorAction Stop }
`, 'Windows QoS', true);
}
