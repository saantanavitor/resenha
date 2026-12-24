// Processo principal do Resenha: janela, seletor de tela e permissões.
const { app, BrowserWindow, WebContentsView, desktopCapturer, ipcMain, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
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
    backgroundColor: '#2b1d2f',
    title: perfil ? `Resenha (perfil ${perfil})` : 'Resenha',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#2b1d2f', symbolColor: '#e6d3b8', height: 32 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // mantém voz e transmissão fluidas com a janela minimizada
      autoplayPolicy: 'no-user-gesture-required', // o áudio da call toca sem precisar clicar antes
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

  // Microfone, captura de tela e tela cheia liberados só para a nossa própria interface.
  // (o player do YouTube roda num iframe dentro dela e não pode herdar essas permissões).
  const nossa = (wc, detalhes) => wc && wc.getURL().startsWith('file://') && detalhes?.isMainFrame !== false;
  const PERMITIDAS = ['media', 'display-capture', 'fullscreen', 'notifications', 'clipboard-sanitized-write'];
  ses.setPermissionRequestHandler((wc, permissao, cb, detalhes) => cb(nossa(wc, detalhes) && PERMITIDAS.includes(permissao)));
  ses.setPermissionCheckHandler((wc, permissao, _origem, detalhes) => nossa(wc, detalhes) && PERMITIDAS.includes(permissao));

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

ipcMain.handle('config', () => {
  const cfg = lerConfig();
  // Para testes: RESENHA_SERVIDOR=http://127.0.0.1:8787 aponta para o servidor local.
  if (process.env.RESENHA_SERVIDOR) cfg.servidor = process.env.RESENHA_SERVIDOR;
  // Para testes: RESENHA_SEM_P2P=1 proíbe conexão direta (simula CGNAT; força a voz pelo servidor).
  if (process.env.RESENHA_SEM_P2P) cfg.semP2P = true;
  return { ...cfg, versao: app.getVersion(), perfil: perfil || null };
});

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

// ── TMDB, para escolher o filme do cinema ───────────────────────────────────────
// O site abre numa página à parte, sem acesso a nada do Resenha: outra sessão, sem preload, sem
// permissões, sem downloads e sem sair do themoviedb.org.
let tmdb = null;
const ehTmdb = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /^(www\.)?themoviedb\.org$/.test(u.hostname);
  } catch {
    return false;
  }
};
const avisarTmdb = (dados) => janela?.webContents.send('tmdb-mudou', dados);

function areaTmdb(a) {
  const n = (v) => Math.max(0, Math.min(10000, Math.round(Number(v) || 0)));
  return { x: n(a?.x), y: n(a?.y), width: n(a?.width), height: n(a?.height) };
}

// Se a página aberta é de um filme ou série, lê o nome, o ano e o pôster.
async function lerFilme(wc) {
  const url = wc.getURL();
  const [, tipo, id] = (ehTmdb(url) && new URL(url).pathname.match(/^\/(movie|tv)\/(\d{1,9})(?=[-/]|$)/)) || [];
  let filme = null;
  if (id) {
    const lido = await wc.executeJavaScriptInIsolatedWorld(7, [{ code: `(() => {
      const og = (p) => document.querySelector('meta[property="og:' + p + '"]')?.content || '';
      return [og('title'), document.title, document.querySelector('.poster img')?.src || og('image')].map(String);
    })()` }]).catch(() => null);
    const [titulo, aba, imagem] = Array.isArray(lido) ? lido : [];
    if (titulo) {
      filme = {
        id: Number(id), tipo, titulo: titulo.replace(/\s*\(\d{4}\)\s*$/, '').slice(0, 120),
        ano: (aba.match(/\((?:[^()]*?\s)?(\d{4})[^()]*\)/) || [])[1] || '',
        poster: (imagem.match(/\/([\w-]+\.(?:jpg|png|webp))(?:\?|$)/) || [])[1] || null,
      };
    }
  }
  if (!wc.isDestroyed() && tmdb?.webContents === wc && wc.getURL() === url) avisarTmdb({ filme, podeVoltar: wc.navigationHistory.canGoBack() });
}

function fecharTmdb() {
  if (!tmdb) return;
  const v = tmdb;
  tmdb = null;
  if (janela && !janela.isDestroyed()) janela.contentView.removeChildView(v);
  v.webContents.close();
}

let sessaoTmdb = null;
ipcMain.on('tmdb-abrir', (_e, area) => {
  fecharTmdb();
  if (!sessaoTmdb) {
    sessaoTmdb = session.fromPartition('persist:tmdb');
    sessaoTmdb.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    sessaoTmdb.setPermissionCheckHandler(() => false);
    sessaoTmdb.on('will-download', (e) => e.preventDefault());
  }
  tmdb = new WebContentsView({ webPreferences: { session: sessaoTmdb, contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const wc = tmdb.webContents;
  tmdb.setBounds(areaTmdb(area));
  janela.contentView.addChildView(tmdb);
  const soTmdb = (e, url) => { if (!ehTmdb(url)) e.preventDefault(); };
  wc.on('will-navigate', soTmdb);
  wc.on('will-redirect', (e, url, _mesma, principal) => { if (principal) soTmdb(e, url); });
  wc.setWindowOpenHandler(({ url }) => {
    if (ehTmdb(url)) wc.loadURL(url);
    return { action: 'deny' };
  });
  wc.on('before-input-event', (_ev, tecla) => { if (tecla.type === 'keyDown' && tecla.key === 'Escape') avisarTmdb({ fechar: true }); });
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'dom-ready', 'page-title-updated']) wc.on(ev, () => lerFilme(wc));
  wc.on('did-fail-load', (_ev, codigo, _d, _u, principal) => {
    if (principal && codigo !== -3 && tmdb?.webContents === wc) { fecharTmdb(); avisarTmdb({ erro: true }); }
  });
  wc.loadURL('https://www.themoviedb.org/movie?language=pt-BR').catch(() => {});
});
ipcMain.on('tmdb-mover', (_e, area) => tmdb?.setBounds(areaTmdb(area)));
ipcMain.on('tmdb-fechar', fecharTmdb);
ipcMain.on('tmdb-voltar', () => tmdb?.webContents.navigationHistory.goBack());

// ── Som de um ou vários aplicativos (ajudante nativo, Windows 10 2004+) ───────────
const AJUDANTE_AUDIO = app.isPackaged
  ? path.join(process.resourcesPath, 'audio-app.exe')
  : path.join(__dirname, 'native', 'bin', 'audio-app.exe');
let capturaApp = null;

function audioDeAppDisponivel() {
  const build = Number(os.release().split('.')[2] || 0);
  return process.platform === 'win32' && build >= 19041 && fs.existsSync(AJUDANTE_AUDIO);
}

function pararCapturaApp() {
  if (!capturaApp) return;
  const p = capturaApp;
  capturaApp = null;
  p.kill();
}

ipcMain.handle('audio-app-disponivel', () => audioDeAppDisponivel());

// Apps com som aberto agora, um por .exe, sem o próprio Resenha.
const EU_EXE = path.basename(process.execPath).toLowerCase();
ipcMain.handle('audio-app-listar', async () => {
  if (!audioDeAppDisponivel()) return [];
  const texto = await new Promise((resolve) => {
    execFile(AJUDANTE_AUDIO, ['--lista'], { windowsHide: true, timeout: 5000, encoding: 'utf8' }, (_erro, saida) => resolve(saida || ''));
  });
  const apps = new Map();
  for (const linha of texto.split('\n')) {
    const [caminho, descricao] = linha.trim().split('\t');
    if (!caminho) continue;
    const exe = path.basename(caminho).toLowerCase();
    if (exe !== EU_EXE && !apps.has(exe)) apps.set(exe, { exe, caminho, nome: descricao || path.basename(caminho) });
  }
  const lista = await Promise.all([...apps.values()].map(async ({ exe, caminho, nome }) => {
    const icone = await app.getFileIcon(caminho, { size: 'normal' }).then((i) => i.toDataURL()).catch(() => null);
    return { exe, nome, icone };
  }));
  return lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
});

ipcMain.handle('audio-app-iniciar', (e, alvo) => {
  pararCapturaApp();
  if (!audioDeAppDisponivel()) return { ok: false, erro: 'Captura do som de um app precisa do Windows 10 (2004) ou mais novo.' };
  let args;
  if (Array.isArray(alvo?.fora)) {
    const nomes = alvo.fora.filter((n) => typeof n === 'string' && /^[^\\/:*?"<>|]{1,200}$/.test(n)).slice(0, 100);
    args = [...new Set([...nomes, EU_EXE])].flatMap((n) => ['--fora', n]);
  } else if (/^\d+$/.test(String(alvo?.hwnd))) args = ['--hwnd', String(alvo.hwnd)];
  else return { ok: false, erro: 'Janela inválida.' };
  return new Promise((resolve) => {
    const proc = spawn(AJUDANTE_AUDIO, args, { windowsHide: true });
    capturaApp = proc;
    let respondeu = false;
    const responder = (r) => { if (!respondeu) { respondeu = true; resolve(r); } };
    proc.stderr.on('data', (d) => {
      const texto = String(d);
      if (texto.includes('ok')) responder({ ok: true });
      else if (texto.includes('erro')) responder({ ok: false, erro: 'Não deu para capturar o som dos apps (' + texto.trim() + ').' });
    });
    proc.stdout.on('data', (dados) => {
      if (capturaApp === proc && !e.sender.isDestroyed()) e.sender.send('audio-app-dados', dados);
    });
    proc.on('error', (err) => responder({ ok: false, erro: err.message }));
    proc.on('exit', () => {
      if (capturaApp === proc) capturaApp = null;
      responder({ ok: false, erro: 'O capturador de áudio fechou.' });
    });
    setTimeout(() => responder({ ok: false, erro: 'O capturador de áudio não respondeu.' }), 5000);
  });
});

ipcMain.on('audio-app-parar', pararCapturaApp);
app.on('will-quit', pararCapturaApp);

// Modelos de supressão de ruído (WebAssembly). O fetch não lê file://, então vêm por aqui.
const MODELOS = new Set(['rnnoise.wasm', 'rnnoise_simd.wasm', 'gtcrn.wasm']);
ipcMain.handle('ler-modelo', (_e, nome) => {
  if (!MODELOS.has(nome)) throw new Error('modelo desconhecido');
  return fs.promises.readFile(path.join(__dirname, 'renderer', 'vendor', 'ruido', nome));
});

ipcMain.on('alertar', () => {
  if (janela && !janela.isFocused()) janela.flashFrame(true);
});

ipcMain.on('abrir-link', (_e, url) => {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
});
