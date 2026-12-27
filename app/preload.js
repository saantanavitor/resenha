// Ponte segura entre a interface (renderer) e o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resenha', {
  config: () => ipcRenderer.invoke('config'),
  // Lista telas e janelas para o seletor de transmissão.
  fontes: () => ipcRenderer.invoke('fontes'),
  // Define qual tela/janela o próximo getDisplayMedia vai capturar.
  escolherFonte: (id, audio) => ipcRenderer.invoke('escolher-fonte', { id, audio }),
  alertar: () => ipcRenderer.send('alertar'),
  // Modelo de IA de supressão de ruído (bytes do .wasm)
  lerModelo: (nome) => ipcRenderer.invoke('ler-modelo', nome),
  abrirLink: (url) => ipcRenderer.send('abrir-link', url),
  // Som de um ou vários aplicativos para a transmissão
  audioApp: {
    disponivel: () => ipcRenderer.invoke('audio-app-disponivel'),
    listar: () => ipcRenderer.invoke('audio-app-listar'),
    iniciar: (alvo) => ipcRenderer.invoke('audio-app-iniciar', alvo),
    parar: () => ipcRenderer.send('audio-app-parar'),
    aoDados: (cb) => {
      const ouvinte = (_e, dados) => cb(dados);
      ipcRenderer.on('audio-app-dados', ouvinte);
      return () => ipcRenderer.removeListener('audio-app-dados', ouvinte);
    },
  },
  // Página do TMDB, para escolher o filme do cinema
  tmdb: {
    abrir: (area) => ipcRenderer.send('tmdb-abrir', area),
    mover: (area) => ipcRenderer.send('tmdb-mover', area),
    fechar: () => ipcRenderer.send('tmdb-fechar'),
    voltar: () => ipcRenderer.send('tmdb-voltar'),
    aoMudar: (cb) => ipcRenderer.on('tmdb-mudou', (_e, dados) => cb(dados)),
  },
  // Site do cinema
  site: {
    abrir: (area) => ipcRenderer.send('site-abrir', area),
    mover: (area) => ipcRenderer.send('site-mover', area),
    esconder: () => ipcRenderer.send('site-esconder'),
    fechar: () => ipcRenderer.send('site-fechar'),
    aoMudar: (cb) => ipcRenderer.on('site-mudou', (_e, dados) => cb(dados)),
  },
  // Apertar para falar: true se o Windows vai avisar a tecla mesmo com o Resenha atrás
  vigiarTecla: (vk) => ipcRenderer.invoke('tecla-vigiar', vk),
  aoTecla: (cb) => ipcRenderer.on('tecla', (_e, apertada) => cb(apertada)),
  // Janela, ícone perto do relógio e início com o Windows
  janela: {
    opcoes: (novas) => ipcRenderer.invoke('janela-opcoes', novas),
    estado: (e) => ipcRenderer.send('estado', e),
    aoVisivel: (cb) => ipcRenderer.on('visivel', (_e, v) => cb(v)),
    aoMudo: (cb) => ipcRenderer.on('bandeja-mudo', () => cb()),
  },
  tempoParado: () => ipcRenderer.invoke('tempo-parado'),
  // Atualização automática
  aoAtualizar: (cb) => ipcRenderer.on('atualizacao-pronta', (_e, versao) => cb(versao)),
  instalarAtualizacao: () => ipcRenderer.send('instalar-atualizacao'),
});
