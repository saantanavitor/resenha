// Permissões do Resenha. O app tem uma cópia idêntica em app/renderer/permissoes.js:
// mantenha as duas iguais.

export const P = {
  ADMIN: 1 << 0, // tudo, ignora canais privados
  GERENCIAR_GRUPO: 1 << 1, // renomear o grupo
  GERENCIAR_CANAIS: 1 << 2, // criar, editar e apagar canais
  GERENCIAR_CARGOS: 1 << 3, // criar/editar cargos abaixo do seu e dar/tirar cargos
  EXPULSAR: 1 << 4, // remover membros com cargo abaixo do seu
  APAGAR_MENSAGENS: 1 << 5, // apagar mensagens dos outros
  ENVIAR_MENSAGENS: 1 << 6,
  FALAR: 1 << 7,
  TRANSMITIR: 1 << 8,
};

export const TODAS = Object.values(P).reduce((a, b) => a | b, 0);
export const PADRAO_TODOS = P.ENVIAR_MENSAGENS | P.FALAR | P.TRANSMITIR;
export const ID_TODOS = 'todos'; // cargo que todo mundo tem

// estado: { dono, cargos: [{ id, perms, posicao }], membros: Map|obj id -> { cargos: [ids] } }
export function permissoes(estado, membroId) {
  if (membroId === estado.dono) return TODAS;
  const meus = new Set([ID_TODOS, ...(cargosDoMembro(estado, membroId))]);
  let p = 0;
  for (const c of estado.cargos) if (meus.has(c.id)) p |= c.perms;
  return p & P.ADMIN ? TODAS : p;
}

export function tem(estado, membroId, perm) {
  return (permissoes(estado, membroId) & perm) === perm;
}

// Posição do cargo mais alto (o dono fica acima de todos).
export function posicaoMaxima(estado, membroId) {
  if (membroId === estado.dono) return Infinity;
  const meus = new Set(cargosDoMembro(estado, membroId));
  let max = 0;
  for (const c of estado.cargos) if (meus.has(c.id) && c.posicao > max) max = c.posicao;
  return max;
}

export function podeVerCanal(estado, membroId, canal) {
  if (!canal.privado) return true;
  if (tem(estado, membroId, P.ADMIN)) return true;
  const meus = new Set(cargosDoMembro(estado, membroId));
  return (canal.cargos || []).some((c) => meus.has(c));
}

function cargosDoMembro(estado, membroId) {
  const m = estado.membros instanceof Map ? estado.membros.get(membroId) : estado.membros[membroId];
  return m?.cargos || [];
}
