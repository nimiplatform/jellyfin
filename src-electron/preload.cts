import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('jellyfinNimiHost', {
  disconnect: () => ipcRenderer.invoke('jellyfin:disconnect'),
  getConnection: () => ipcRenderer.invoke('jellyfin:get-connection'),
  prepareServerOrigin: (serverUrl: string) =>
    ipcRenderer.invoke('jellyfin:prepare-server-origin', { serverUrl }),
  saveConnection: (profile: Record<string, unknown>) =>
    ipcRenderer.invoke('jellyfin:save-connection', { profile }),
});
