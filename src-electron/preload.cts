import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('jellyfinNimiHost', {
  connect: (payload: {
    serverUrl: string;
    authMode: 'credentials' | 'api-key';
    username?: string;
    password?: string;
    apiKey?: string;
    preferredUsername?: string;
  }) => ipcRenderer.invoke('jellyfin:connect', payload),
  disconnect: () => ipcRenderer.invoke('jellyfin:disconnect'),
  getConnection: () => ipcRenderer.invoke('jellyfin:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('jellyfin:get-reconnect-hint'),
  testServer: (serverUrl: string) => ipcRenderer.invoke('jellyfin:test-server', { serverUrl }),
});
