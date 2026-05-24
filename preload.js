const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  processVideo: (params) => ipcRenderer.invoke('process-video', params),
  selectOutputFolder: () => ipcRenderer.invoke('select-output-folder'),
  checkWhisper: () => ipcRenderer.invoke('check-whisper'),
  installWhisper: () => ipcRenderer.invoke('install-whisper'),
  onLogMessage: (callback) => {
    const handler = (_, msg) => callback(msg)
    ipcRenderer.on('log-message', handler)
    return () => ipcRenderer.removeListener('log-message', handler)
  },
})
