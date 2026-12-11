import { useEffect, useState } from 'react';
import { apiRequest } from './api';
import type { MonitorState, NetworkDevice } from './types';

const EMPTY_STATE: MonitorState = {
  snapshot: null,
  devices: [],
  blockedDevices: [],
  deviceThrottles: [],
  capabilities: null,
  history: [],
  hotspotHistory: [],
};

interface StateMutationResponse {
  state: MonitorState;
}

interface HotspotControlResponse extends StateMutationResponse {
  result: {
    ok: boolean;
    state: string;
    reason: string;
    isAdministrator: boolean;
  };
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected local API error.';
}

export function useLiveMonitor() {
  const [state, setState] = useState<MonitorState>(EMPTY_STATE);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let retryTimer: number | undefined;
    let socket: WebSocket | undefined;

    const connect = async () => {
      try {
        await apiRequest<{ authenticated: boolean }>('/api/session');
        const initialState = await apiRequest<MonitorState>('/api/state');
        if (disposed) return;
        setState(initialState);
        setError(null);

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(`${protocol}//${window.location.host}/api/live`);
        socket.onopen = () => {
          if (!disposed) setConnected(true);
        };
        socket.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data) as { type?: string; data?: MonitorState };
            if (message.type === 'state' && message.data && !disposed) {
              setState(message.data);
              setError(null);
            }
          } catch {
            setError('Received an unreadable local monitoring update.');
          }
        };
        socket.onerror = () => {
          if (!disposed) setConnected(false);
        };
        socket.onclose = () => {
          if (disposed) return;
          setConnected(false);
          retryTimer = window.setTimeout(connect, 3000);
        };
      } catch (requestError) {
        if (disposed) return;
        setConnected(false);
        setError(messageFromError(requestError));
        retryTimer = window.setTimeout(connect, 4000);
      }
    };

    void connect();
    return () => {
      disposed = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, []);

  const refresh = async () => {
    const nextState = await apiRequest<MonitorState>('/api/refresh', { method: 'POST' });
    setState(nextState);
    return nextState;
  };

  const renameDevice = async (deviceId: string, name: string): Promise<NetworkDevice> => {
    const result = await apiRequest<{ device: NetworkDevice }>(`/api/devices/${encodeURIComponent(deviceId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
    setState((current) => ({
      ...current,
      devices: current.devices.map((device) => device.id === deviceId ? result.device : device),
    }));
    return result.device;
  };

  const applyMutation = (result: StateMutationResponse) => {
    setState(result.state);
    return result.state;
  };

  const controlHotspot = async (enabled: boolean) => {
    const result = await apiRequest<HotspotControlResponse>('/api/hotspot/control', {
      method: 'POST',
      body: JSON.stringify({ enabled, confirmed: true }),
    });
    applyMutation(result);
    return result.result;
  };

  const blockDevice = async (deviceId: string) => {
    const result = await apiRequest<StateMutationResponse>(`/api/devices/${encodeURIComponent(deviceId)}/block`, {
      method: 'POST',
      body: JSON.stringify({ confirmed: true }),
    });
    return applyMutation(result).blockedDevices;
  };

  const pauseDevice = async (deviceId: string) => {
    const result = await apiRequest<StateMutationResponse>(`/api/devices/${encodeURIComponent(deviceId)}/pause`, {
      method: 'POST',
      body: JSON.stringify({ confirmed: true }),
    });
    return applyMutation(result).blockedDevices;
  };

  const resumeDevice = async (deviceId: string) => {
    const result = await apiRequest<StateMutationResponse>(`/api/devices/${encodeURIComponent(deviceId)}/resume`, {
      method: 'POST',
      body: JSON.stringify({ confirmed: true }),
    });
    return applyMutation(result).blockedDevices;
  };

  const unblockDevice = async (deviceId: string) => {
    const result = await apiRequest<StateMutationResponse>(`/api/blocked-devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmed: true }),
    });
    return applyMutation(result).blockedDevices;
  };

  const applyDownloadLimit = async (deviceId: string, downloadMbps: number) => {
    const result = await apiRequest<StateMutationResponse>(`/api/devices/${encodeURIComponent(deviceId)}/throttle`, {
      method: 'POST',
      body: JSON.stringify({ confirmed: true, downloadMbps }),
    });
    return applyMutation(result).deviceThrottles;
  };

  const removeDownloadLimit = async (throttleId: string) => {
    const result = await apiRequest<StateMutationResponse>(`/api/device-throttles/${encodeURIComponent(throttleId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmed: true }),
    });
    return applyMutation(result).deviceThrottles;
  };

  return {
    ...state,
    connected,
    error,
    refresh,
    renameDevice,
    controlHotspot,
    blockDevice,
    pauseDevice,
    resumeDevice,
    unblockDevice,
    applyDownloadLimit,
    removeDownloadLimit,
  };
}
