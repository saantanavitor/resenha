// Processo principal do Resenha: janela, seletor de tela e permissões.
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');

// Para testar dois clientes no mesmo PC: electron . --perfil=2
const perfil = (process.argv.find((a) => a.startsWith('--perfil=')) || '').split('=')[1];
if (perfil) app.setPath('userData', path.join(app.getPath('appData'), `Resenha-perfil-${perfil}`));
else if (!app.requestSingleInstanceLock()) app.quit();

function lerConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  } catch {
    return {};
  }
}

let janela = null;
let fonteEscolhida = null; // { id, audio } para o próximo getDisplayMedia

function criarJanela() {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 560,
    backgroundColor: '#1a1b1e',
    title: perfil ? `Resenha (perfil ${perfil})` : 'Resenha',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#141517', symbolColor: '#b5bac1', height: 32 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // mantém voz e transmissão fluidas com a janela minimizada
    },
  });

  janela.once('ready-to-show', () => janela.show());
  janela.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Links clicados no chat abrem no navegador, nunca dentro do app.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => {
  const ses = session.defaultSession;

  // Microfone e captura de tela liberados só para a nossa própria interface.
  const nossa = (wc) => wc && wc.getURL().startsWith('file://');
  ses.setPermissionRequestHandler((wc, permissao, cb) => {
    cb(nossa(wc) && ['media', 'display-capture', 'notifications', 'clipboard-sanitized-write'].includes(permissao));
  });
  ses.setPermissionCheckHandler((wc, permissao) =>
    nossa(wc) && ['media', 'display-capture', 'notifications', 'clipboard-sanitized-write'].includes(permissao));

  // getDisplayMedia na interface → usa a fonte escolhida no nosso seletor.
  ses.setDisplayMediaRequestHandler(async (_req, callback) => {
    const escolha = fonteEscolhida;
    fonteEscolhida = null;
    if (!escolha) return callback({});
    const fontes = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const fonte = fontes.find((f) => f.id === escolha.id);
    if (!fonte) return callback({});
    // 'loopback' = áudio do sistema (Windows). Ver AUDIO_MODO abaixo para evitar eco das vozes.
    callback(escolha.audio ? { video: fonte, audio: AUDIO_MODO } : { video: fonte });
  });

  criarJanela();
  iniciarAtualizacoes();
});

// Atualização automática pelas Releases do GitHub: baixa em segundo plano e
// instala ao reiniciar (ou quando o app for fechado).
function iniciarAtualizacoes() {
  if (!app.isPackaged || perfil) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    janela?.webContents.send('atualizacao-pronta', info.version);
  });
  autoUpdater.on('error', (e) => console.warn('atualização:', e?.message));
  const verificar = () => autoUpdater.checkForUpdates().catch(() => {});
  verificar();
  setInterval(verificar, 6 * 60 * 60 * 1000);
}

ipcMain.on('instalar-atualizacao', () => autoUpdater.quitAndInstall(true, true));

// Captura o som do PC sem incluir o próprio Resenha (as vozes dos amigos),
// senão eles se ouviriam com atraso na transmissão.
const AUDIO_MODO = 'loopback';

app.on('second-instance', () => {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.focus();
});

app.on('window-all-closed', () => app.quit());

ipcMain.handle('config', () => ({ ...lerConfig(), versao: app.getVersion(), perfil: perfil || null }));

ipcMain.handle('fontes', async () => {
  const fontes = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true,
  });
  return fontes
    .filter((f) => f.name !== janela?.getTitle())
    .map((f) => ({
      id: f.id,
      nome: f.name,
      tipo: f.id.startsWith('screen') ? 'tela' : 'janela',
      thumb: f.thumbnail.isEmpty() ? null : f.thumbnail.toDataURL(),
      icone: f.appIcon && !f.appIcon.isEmpty() ? f.appIcon.toDataURL() : null,
    }));
});

ipcMain.handle('escolher-fonte', (_e, escolha) => {
  fonteEscolhida = escolha && typeof escolha.id === 'string' ? { id: escolha.id, audio: !!escolha.audio } : null;
});

ipcMain.on('alertar', () => {
  if (janela && !janela.isFocused()) janela.flashFrame(true);
});

ipcMain.on('abrir-link', (_e, url) => {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
});
