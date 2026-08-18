const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  bootstrap: () => ipcRenderer.invoke('launcher:bootstrap'),
  setLanguage: (code) => ipcRenderer.invoke('launcher:set-language', code),
  chooseBundle: () => ipcRenderer.invoke('launcher:choose-bundle'),
  getReport: () => ipcRenderer.invoke('launcher:get-report'),
  copyReport: () => ipcRenderer.invoke('launcher:copy-report'),
  saveReport: () => ipcRenderer.invoke('launcher:save-report'),
  start: (settings) => ipcRenderer.invoke('tor:start', settings),
  stop: () => ipcRenderer.invoke('tor:stop'),
  probe: () => ipcRenderer.invoke('tor:probe'),
  newCircuit: () => ipcRenderer.invoke('tor:new-circuit'),
  restart: (settings) => ipcRenderer.invoke('tor:restart', settings),
  exitRelayStats: (options) => ipcRenderer.invoke('tor:exit-relay-stats', options),
  applyExitCountry: (settings) => ipcRenderer.invoke('tor:apply-exit-country', settings),
  status: () => ipcRenderer.invoke('tor:status'),
  openExternal: (url) => ipcRenderer.invoke('launcher:open-external', url),
  onEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('tor:event', listener);
    return () => ipcRenderer.removeListener('tor:event', listener);
  },
});
