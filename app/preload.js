// Ponte segura entre a interface (renderer) e o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resenha', {
  config: () => ipcRenderer.invoke('config'),
  // Lista telas e janelas para o seletor de transmissão.
  fontes: () => ipcRenderer.invoke('fontes'),
  // Define qual tela/janela o próximo getDisplayMedia vai capturar.
  escolherFonte: (id, audio) => ipcRenderer.invoke('escolher-fonte', { id, audio }),
  alertar: () => ipcRenderer.send('alertar'),
  abrirLink: (url) => ipcRenderer.send('abrir-link', url),
  // Atualização automática
  aoAtualizar: (cb) => ipcRenderer.on('atualizacao-pronta', (_e, versao) => cb(versao)),
  instalarAtualizacao: () => ipcRenderer.send('instalar-atualizacao'),
});
