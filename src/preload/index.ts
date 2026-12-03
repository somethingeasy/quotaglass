import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, QuotaGlassApi } from '../shared/types';

const api: QuotaGlassApi & { onOpenSettings(cb: () => void): () => void } = {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (cb) => {
    const h = (_: unknown, s: AppState) => cb(s);
    ipcRenderer.on('state', h);
    return () => ipcRenderer.removeListener('state', h);
  },
  onOpenSettings: (cb) => {
    const h = () => cb();
    ipcRenderer.on('open-settings', h);
    return () => ipcRenderer.removeListener('open-settings', h);
  },
  refresh: (id) => ipcRenderer.invoke('refresh', id),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  saveProvider: (id, patch) => ipcRenderer.invoke('provider:save', id, patch),
  setSecret: (name, value) => ipcRenderer.invoke('secret:set', name, value),
  webLogin: (id, method) => ipcRenderer.invoke('web:login', id, method),
  webFinishLogin: () => ipcRenderer.invoke('web:finish'),
  webCancelLogin: () => ipcRenderer.invoke('web:cancel'),
  openLoginPage: (id) => ipcRenderer.invoke('web:open-page', id),
  importSession: (id, text) => ipcRenderer.invoke('web:import', id, text),
  webLogout: (id) => ipcRenderer.invoke('web:logout', id),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  relaunch: () => ipcRenderer.send('relaunch'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  resize: (h) => ipcRenderer.send('resize', h),
  hide: () => ipcRenderer.send('hide'),
  quit: () => ipcRenderer.send('quit'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
};

contextBridge.exposeInMainWorld('quotaglass', api);
