// Permissões do Resenha. Cópia de server/src/permissoes.js (sem "export"):
// mantenha as duas iguais.
(() => {
  const P = {
    ADMIN: 1 << 0,
    GERENCIAR_GRUPO: 1 << 1,
    GERENCIAR_CANAIS: 1 << 2,
    GERENCIAR_CARGOS: 1 << 3,
    EXPULSAR: 1 << 4,
    APAGAR_MENSAGENS: 1 << 5,
    ENVIAR_MENSAGENS: 1 << 6,
    FALAR: 1 << 7,
    TRANSMITIR: 1 << 8,
  };
  const TODAS = Object.values(P).reduce((a, b) => a | b, 0);
  const ID_TODOS = 'todos';

  function cargosDoMembro(estado, membroId) {
    const m = estado.membros instanceof Map ? estado.membros.get(membroId) : estado.membros[membroId];
    return m?.cargos || [];
  }

  function permissoes(estado, membroId) {
    if (membroId === estado.dono) return TODAS;
    const meus = new Set([ID_TODOS, ...cargosDoMembro(estado, membroId)]);
    let p = 0;
    for (const c of estado.cargos) if (meus.has(c.id)) p |= c.perms;
    return p & P.ADMIN ? TODAS : p;
  }

  function tem(estado, membroId, perm) {
    return (permissoes(estado, membroId) & perm) === perm;
  }

  function posicaoMaxima(estado, membroId) {
    if (membroId === estado.dono) return Infinity;
    const meus = new Set(cargosDoMembro(estado, membroId));
    let max = 0;
    for (const c of estado.cargos) if (meus.has(c.id) && c.posicao > max) max = c.posicao;
    return max;
  }

  function podeVerCanal(estado, membroId, canal) {
    if (!canal.privado) return true;
    if (tem(estado, membroId, P.ADMIN)) return true;
    const meus = new Set(cargosDoMembro(estado, membroId));
    return (canal.cargos || []).some((c) => meus.has(c));
  }

  // Textos da tela de cargos
  const DESCRICOES = [
    [P.ADMIN, 'Administrador', 'Todas as permissões e acesso a todos os canais.'],
    [P.GERENCIAR_GRUPO, 'Gerenciar grupo', 'Mudar o nome do grupo.'],
    [P.GERENCIAR_CANAIS, 'Gerenciar canais', 'Criar, editar, tornar privados e apagar canais.'],
    [P.GERENCIAR_CARGOS, 'Gerenciar cargos', 'Criar e editar cargos abaixo do seu e dar cargos aos membros.'],
    [P.EXPULSAR, 'Expulsar membros', 'Remover do grupo quem tem cargo abaixo do seu.'],
    [P.APAGAR_MENSAGENS, 'Apagar mensagens', 'Apagar mensagens de outras pessoas.'],
    [P.ENVIAR_MENSAGENS, 'Enviar mensagens', 'Escrever nos canais de texto.'],
    [P.FALAR, 'Falar', 'Ser ouvido nas salas de voz.'],
    [P.TRANSMITIR, 'Transmitir', 'Compartilhar a tela nas salas de voz.'],
  ];

  window.Permissoes = { P, TODAS, ID_TODOS, permissoes, tem, posicaoMaxima, podeVerCanal, DESCRICOES };
})();
