import { describe, expect, it } from 'vitest';
import { fecharViagem, mesclar, seed, type Estado } from './domain';
import {
  MAX_IDADE_SNAPSHOT_MS, estadoParaRestaurar, listarSnapshots, removerSnapshot,
  salvarSnapshotFechamento, type Armazenamento,
} from './snapshots';

function memoria(limite = Infinity): Armazenamento & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (k) => dados.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limite) throw new Error('QuotaExceededError');
      dados.set(k, v);
    },
    removeItem: (k) => { dados.delete(k); },
  };
}

const comFoto = (): Estado => {
  const s = seed();
  const entregue = s.cargas.find((c) => c.canhoto) ?? s.cargas[0];
  entregue.canhoto = {
    recebidoPor: 'Maria', quando: 1,
    foto: 'data:image/jpeg;base64,' + 'x'.repeat(5000),
    assinatura: 'data:image/png;base64,' + 'y'.repeat(2000),
  };
  return s;
};

describe('snapshot antes de fechar a viagem', () => {
  it('guarda cópia completa e isolada por empresa/demonstração', () => {
    const arm = memoria();
    const s = seed();
    const r = salvarSnapshotFechamento('empresa-1', s, arm, 1000);
    expect(r.ok).toBe(true);
    const lista = listarSnapshots('empresa-1', arm, 1000);
    expect(lista).toHaveLength(1);
    expect(lista[0].viagemId).toBe(s.viagemId);
    expect(lista[0].estado.cargas).toHaveLength(s.cargas.length);
    expect(lista[0].estado.passagens).toHaveLength(s.passagens.length);
    // demonstração e outra empresa não enxergam o snapshot
    expect(listarSnapshots(null, arm, 1000)).toHaveLength(0);
    expect(listarSnapshots('empresa-2', arm, 1000)).toHaveLength(0);
    // é cópia: mexer no estado depois não altera o snapshot
    s.cargas.length = 0;
    expect(listarSnapshots('empresa-1', arm, 1000)[0].estado.cargas.length).toBeGreaterThan(0);
  });

  it('retenção: mantém só os 3 últimos e descarta vencidos (>180 dias)', () => {
    const arm = memoria();
    for (let i = 0; i < 5; i++) {
      const s = seed();
      s.viagemNome = `Viagem ${i + 1}`;
      expect(salvarSnapshotFechamento(null, s, arm, 1000 + i).ok).toBe(true);
    }
    const lista = listarSnapshots(null, arm, 2000);
    expect(lista.map((x) => x.viagemNome)).toEqual(['Viagem 5', 'Viagem 4', 'Viagem 3']);
    expect(listarSnapshots(null, arm, 2000 + MAX_IDADE_SNAPSHOT_MS + 1)).toHaveLength(0);
  });

  it('sem espaço para as fotos, guarda sem imagens em vez de falhar', () => {
    const s = comFoto();
    const tamanhoComFoto = JSON.stringify(s).length;
    const arm = memoria(tamanhoComFoto - 1000); // não cabe com foto, cabe sem
    const r = salvarSnapshotFechamento(null, s, arm, 1000);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.snapshot.semFotos).toBe(true);
      const canhotos = r.snapshot.estado.cargas.map((c) => c.canhoto).filter(Boolean);
      expect(canhotos.length).toBeGreaterThan(0);
      expect(canhotos.every((c) => !c!.foto && !c!.assinatura)).toBe(true);
      // o restante do canhoto (quem recebeu) continua lá
      expect(canhotos.some((c) => c!.recebidoPor === 'Maria')).toBe(true);
    }
  });

  it('sem espaço nenhum, avisa o erro em vez de fingir que guardou', () => {
    const r = salvarSnapshotFechamento(null, seed(), memoria(10), 1000);
    expect(r.ok).toBe(false);
  });

  it('remover apaga só o snapshot escolhido', () => {
    const arm = memoria();
    salvarSnapshotFechamento(null, seed(), arm, 1000);
    salvarSnapshotFechamento(null, seed(), arm, 2000);
    const [maisNovo] = listarSnapshots(null, arm, 2000);
    const restantes = removerSnapshot(null, maisNovo.id, arm, 2000);
    expect(restantes).toHaveLength(1);
    expect(listarSnapshots(null, arm, 2000)).toHaveLength(1);
  });

  it('restaurar reabre a viagem sem a sincronização desfazer', () => {
    const arm = memoria();
    const antes = seed();
    salvarSnapshotFechamento('empresa-1', antes, arm, 1000);
    const fechada = fecharViagem(JSON.parse(JSON.stringify(antes)) as Estado, 2000);
    expect(fechada.historico.some((h) => h.id === antes.viagemId)).toBe(true);

    const [snap] = listarSnapshots('empresa-1', arm, 2000);
    const restaurado = estadoParaRestaurar(snap, fechada.historico, 3000);
    expect(restaurado.viagemId).not.toBe(antes.viagemId);
    expect(restaurado.cargas).toHaveLength(antes.cargas.length);
    expect(restaurado.passagens).toHaveLength(antes.passagens.length);
    // resumo do fechamento desfeito sai; a viagem volta a ficar em andamento
    expect(restaurado.historico.some((h) => h.id === antes.viagemId)).toBe(false);
    // outro aparelho ainda na viagem nova não desfaz a restauração ao juntar
    const juntado = mesclar(fechada, restaurado);
    expect(juntado.viagemId).toBe(restaurado.viagemId);
    expect(juntado.passagens).toHaveLength(antes.passagens.length);
  });
});
