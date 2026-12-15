import { migrar, novoCodigo, type Estado, type ResumoViagem } from './domain';

/* Snapshot automático antes de fechar a viagem.
 *
 * Fechar a viagem é destrutivo na tela (passagens e volumes entregues saem,
 * só o resumo fica no histórico). Antes de fechar, guardamos uma cópia
 * completa do estado NESTE aparelho (localStorage), isolada por empresa —
 * a demonstração tem a sua própria gaveta e nunca mistura com dados reais.
 *
 * Retenção: últimos 3 fechamentos, no máximo 180 dias. O snapshot é
 * exportável (Configurações > Backup e dados > baixar) e restaurável como
 * "viagem reaberta" (ver estadoParaRestaurar).
 *
 * Fotos/assinaturas de canhoto são imagens embutidas e pesam: se o estado
 * for grande ou faltar espaço no aparelho, o snapshot é guardado sem elas
 * (marcado semFotos) em vez de simplesmente não existir. */

export interface SnapshotFechamento {
  id: string;
  criadoEm: number;
  viagemId: string;
  viagemNome: string;
  empresa: string;
  semFotos: boolean;
  estado: Estado;
}

export const MAX_SNAPSHOTS = 3;
export const MAX_IDADE_SNAPSHOT_MS = 180 * 24 * 60 * 60 * 1000;
/** Acima disso (em caracteres de JSON) já guarda sem fotos, para não
    estourar a cota do aparelho junto com a cópia principal do estado. */
export const LIMITE_JSON_COM_FOTOS = 1_500_000;

export interface Armazenamento {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const chaveSnapshots = (empresaId: string | null) =>
  `navegagestao-snapshots-fechamento-${empresaId ?? 'demo'}`;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function semImagens(estado: Estado): Estado {
  const copia = clone(estado);
  for (const c of copia.cargas) {
    if (c.canhoto) {
      delete c.canhoto.foto;
      delete c.canhoto.assinatura;
    }
  }
  return copia;
}

function valido(x: unknown): x is SnapshotFechamento {
  if (!x || typeof x !== 'object') return false;
  const s = x as Partial<SnapshotFechamento>;
  return typeof s.id === 'string'
    && typeof s.criadoEm === 'number'
    && !!s.estado && typeof s.estado === 'object'
    && Array.isArray((s.estado as Estado).cargas);
}

/** Snapshots guardados, do mais novo para o mais velho, já sem os vencidos. */
export function listarSnapshots(
  empresaId: string | null,
  armazenamento: Armazenamento = localStorage,
  agora = Date.now(),
): SnapshotFechamento[] {
  try {
    const raw = armazenamento.getItem(chaveSnapshots(empresaId));
    if (!raw) return [];
    const lista = JSON.parse(raw) as unknown;
    if (!Array.isArray(lista)) return [];
    return lista
      .filter(valido)
      .filter((s) => agora - s.criadoEm <= MAX_IDADE_SNAPSHOT_MS)
      .sort((a, b) => b.criadoEm - a.criadoEm)
      .slice(0, MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

export type ResultadoSnapshot =
  | { ok: true; snapshot: SnapshotFechamento; total: number }
  | { ok: false; erro: string };

/** Guarda o snapshot do estado atual. Chamar ANTES de fecharViagem. */
export function salvarSnapshotFechamento(
  empresaId: string | null,
  estado: Estado,
  armazenamento: Armazenamento = localStorage,
  agora = Date.now(),
): ResultadoSnapshot {
  const completo = clone(estado);
  const grande = JSON.stringify(completo).length > LIMITE_JSON_COM_FOTOS;
  const novo: SnapshotFechamento = {
    id: `snap-${agora}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: agora,
    viagemId: estado.viagemId,
    viagemNome: estado.viagemNome,
    empresa: estado.config.empresa,
    semFotos: grande,
    estado: grande ? semImagens(completo) : completo,
  };
  const anteriores = listarSnapshots(empresaId, armazenamento, agora)
    .filter((s) => s.id !== novo.id);
  const chave = chaveSnapshots(empresaId);

  // Tenta da forma mais completa para a mais enxuta; só desiste no fim.
  const tentativas: SnapshotFechamento[][] = [
    [novo, ...anteriores].slice(0, MAX_SNAPSHOTS),
  ];
  if (!novo.semFotos) {
    const enxuto = (s: SnapshotFechamento): SnapshotFechamento =>
      ({ ...s, semFotos: true, estado: semImagens(s.estado) });
    tentativas.push([enxuto(novo), ...anteriores.map(enxuto)].slice(0, MAX_SNAPSHOTS));
    tentativas.push([enxuto(novo)]);
  } else {
    tentativas.push([novo]);
  }

  let ultimoErro: unknown = null;
  for (const lista of tentativas) {
    try {
      armazenamento.setItem(chave, JSON.stringify(lista));
      return { ok: true, snapshot: lista[0], total: lista.length };
    } catch (e) {
      ultimoErro = e;
    }
  }
  return {
    ok: false,
    erro: ultimoErro instanceof Error ? ultimoErro.message : 'Sem espaço no aparelho para o snapshot.',
  };
}

export function removerSnapshot(
  empresaId: string | null,
  id: string,
  armazenamento: Armazenamento = localStorage,
  agora = Date.now(),
): SnapshotFechamento[] {
  const restantes = listarSnapshots(empresaId, armazenamento, agora).filter((s) => s.id !== id);
  try {
    if (restantes.length) armazenamento.setItem(chaveSnapshots(empresaId), JSON.stringify(restantes));
    else armazenamento.removeItem(chaveSnapshots(empresaId));
  } catch { /* sem armazenamento: a lista em tela já reflete a remoção */ }
  return restantes;
}

/** Estado pronto para restaurar um snapshot como viagem REABERTA.
 *
 * Ganha um viagemId novo de propósito: se voltasse com o id original, a
 * junção entre aparelhos (domain.mesclar) veria esse id no histórico da
 * viagem atual e desfaria a restauração no próximo sincronismo. O histórico
 * atual é preservado (viagens fechadas depois do snapshot não somem), menos
 * o resumo da própria viagem reaberta, que volta a ficar em andamento e gera
 * um resumo novo ao fechar de novo. */
export function estadoParaRestaurar(
  snapshot: SnapshotFechamento,
  historicoAtual: ResumoViagem[],
  agora = Date.now(),
): Estado {
  const estado = migrar(clone(snapshot.estado));
  const historico = new Map<string, ResumoViagem>();
  for (const h of [...estado.historico, ...historicoAtual]) {
    if (h.id !== snapshot.viagemId) historico.set(h.id, h);
  }
  return {
    ...estado,
    viagemId: novoCodigo('VG', 5),
    viagemNome: /\(reaberta\)$/.test(estado.viagemNome)
      ? estado.viagemNome
      : `${estado.viagemNome} (reaberta)`,
    historico: [...historico.values()].sort((a, b) => b.fechadaEm - a.fechadaEm),
    atualizadoEm: agora,
  };
}
