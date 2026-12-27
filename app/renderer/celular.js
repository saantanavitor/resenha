// O celular da mesma conta: no PC, o QR code; no celular, a leitura dele, a barra curta e os
// botões que fazem o papel das teclas.
'use strict';

// ── No PC: mostrar o QR code ─────────────────────────────────────────────────
let timerCodigo = null;

function pedirCodigo() {
  const c = conexaoAtiva();
  if (!c?.online) return toast('Espere conectar na casa.');
  $('clEstado').textContent = 'Gerando o código…';
  $('clQr').hidden = $('clPasso').hidden = $('clNovo').hidden = true;
  c.enviar({ type: 'aparelho-codigo' });
}
$('cfgCelular').onclick = () => { fecharConfig(); $('modalCelular').hidden = false; pedirCodigo(); };

function mostrarCodigo(msg) {
  if ($('modalCelular').hidden) return;
  QR.desenhar($('clQr'), `${config.web}#c=${msg.codigo}`);
  $('clCodigo').textContent = msg.codigo;
  $('clEndereco').textContent = config.web.replace(/^https:\/\//, '');
  $('clQr').hidden = $('clPasso').hidden = false;
  $('clSair').hidden = !msg.aparelhos;
  $('clSair').textContent = msg.aparelhos === 1 ? 'Desconectar meu celular' : `Desconectar meus ${msg.aparelhos} celulares`;
  const fim = Date.now() + msg.vale;
  clearInterval(timerCodigo);
  const contar = () => {
    const s = Math.max(0, Math.ceil((fim - Date.now()) / 1000));
    $('clEstado').textContent = s ? `Vale por ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} e só para um celular. Não mande para ninguém: quem abrir entra como você.` : 'Este código venceu.';
    if (s) return;
    clearInterval(timerCodigo);
    $('clQr').hidden = $('clPasso').hidden = true;
    $('clNovo').hidden = false;
  };
  timerCodigo = setInterval(contar, 1000);
  contar();
}

function aoConectarCelular() {
  clearInterval(timerCodigo);
  if ($('modalCelular').hidden) return toast('Um celular foi conectado à sua conta.', 5000);
  $('clQr').hidden = $('clPasso').hidden = true;
  $('clNovo').hidden = $('clSair').hidden = false;
  $('clEstado').textContent = 'Celular conectado ✔ Quando você entrar por ele, este PC sai de casa, e o contrário também.';
}
$('clNovo').onclick = pedirCodigo;
$('clSair').onclick = () => {
  conexaoAtiva()?.enviar({ type: 'aparelhos-sair' });
  $('clSair').hidden = true;
  toast('Celulares desconectados da sua conta.');
};
function fecharCelular() { $('modalCelular').hidden = true; clearInterval(timerCodigo); }
$('clFechar').onclick = fecharCelular;

// ── No celular: entrar com o código ──────────────────────────────────────────

async function conectarAparelho(codigo) {
  const erro = $('ccErro');
  erro.textContent = '';
  codigo = codigo.replace(/^.*#c=/, '').replace(/\s/g, '').toLowerCase();
  if (!codigo) { erro.textContent = 'Digite o código que aparece no PC.'; return; }
  $('ccOk').disabled = true;
  try {
    const r = await fetch(`${servidor()}/api/conectar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) });
    const dados = await r.json();
    if (dados.erro) throw new Error(dados.erro);
    const velha = conexoes.get(dados.convite);
    if (velha) removerGrupo(velha);
    const g = { convite: dados.convite, nomeGrupo: dados.nomeGrupo, membroId: dados.membro.id, token: dados.token };
    grupos.push(g);
    salvarGrupos();
    const c = new Conexao(g);
    conexoes.set(g.convite, c);
    c.tomar = true; // acabou de ler o código: quer usar aqui
    c.conectar();
    $('modalGrupo').hidden = true;
    abrirGrupo(g.convite);
    toast(NO_NAVEGADOR ? 'Celular conectado à sua conta.' : 'Este PC entrou na sua conta.');
  } catch (e) {
    const texto = e instanceof TypeError ? 'Não foi possível falar com o servidor.' : e.message;
    if (!$('modalGrupo').hidden) $('grupoErro').textContent = texto;
    else if (conexaoAtiva()) toast(texto, 5000);
    else erro.textContent = texto;
  } finally {
    $('ccOk').disabled = false;
  }
}

// O código vem depois do # (não vai para servidor nenhum) e sai do endereço assim que é lido.
function lerCodigoDoEndereco() {
  const m = /^#c=([\w-]+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  conectarAparelho(m[1]);
}

if (NO_NAVEGADOR) {
  $('cfgCelular').hidden = noCelular(); // navegador do computador também pode ser o aparelho principal
  $('cfgAvancado').hidden = true;
  $('btnTransmitir').hidden = !navigator.mediaDevices?.getDisplayMedia;
  $('sgPc').hidden = true;
  $('sgWeb').hidden = false;
  $('sgWeb').onsubmit = (e) => { e.preventDefault(); conectarAparelho($('ccCodigo').value); };
  $('ccConvite').onclick = abrirModalGrupo;
  window.addEventListener('hashchange', lerCodigoDoEndereco);
}

// ── Barra e botões de toque ──────────────────────────────────────────────────
$('btnChat').onclick = () => abrirLateral('chat');
$('latFechar').onclick = alternarLateral;
$('btnMais').onclick = (e) => {
  const q = meuQuarto(conexaoAtiva());
  abrirMenu({ preventDefault() {}, stopPropagation: () => e.stopPropagation(), clientX: window.innerWidth, clientY: $('dock').getBoundingClientRect().top - $('menu').offsetHeight }, [
    itemMenu('Moradores', () => abrirLateral('moradores')),
    itemMenu('Meu visual', () => abrirAvatar()),
    itemMenu('Mostrar ou esconder o mapa', () => alternarMapa()),
    sepMenu(),
    ...(q ? itensDoQuarto(q) : []),
    sepMenu(),
    itemMenu('Ajustes', () => $('btnConfig').click()),
    itemMenu('Sair de casa', () => $('btnSairVoz').click(), 'perigo'),
  ]);
  const topo = $('dock').getBoundingClientRect().top - $('menu').offsetHeight - 10;
  $('menu').style.top = Math.max(8, topo) + 'px';
};

function fecharGaveta() { if (noCelular() && lateral.aberto) alternarLateral(); }

// Chamado a cada quadro do mapa: o que daria para fazer com E e Q vira botão.
let acoesNaTela = '';
function atualizarAcoes() {
  if (!NO_NAVEGADOR) return;
  const mao = emCasa() && minhaMao();
  const u = noCelular() && emCasa() && !decoracao ? mundo.uso : null;
  const gole = noCelular() && mao && !decoracao ? (Casa.COMIDAS[mao.i]?.come ? 'Morder' : 'Beber') : '';
  const agora = `${u?.rotulo || ''}|${gole}`;
  if (agora === acoesNaTela) return;
  acoesNaTela = agora;
  $('btnUsar').hidden = !u;
  $('btnUsar').textContent = u?.rotulo || '';
  $('btnGole').hidden = !gole;
  $('btnGole').textContent = gole;
}
$('btnUsar').onclick = usar;
$('btnGole').onclick = darGole;
