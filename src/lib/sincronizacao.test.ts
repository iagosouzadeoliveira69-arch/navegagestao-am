import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  avancarRelogio, carimbarAlteracoes, compararCarimbo, detectarConflitos, estadoValido,
  estadoVazio, fecharViagem, jsonCanonico, mesclar, mesclarComConflitos, migrar,
  passagensAtivas, reverterNaoAutorizado, secoesAlteradas, seed,
  type Carga, type Estado, type Passagem,
} from './domain';
import {
  aplicarFotoEnviada, bytesDataUrl, caminhoFotoCanhoto, dataUrlParaBlob, enviarFotosPendentes,
  fotosPendentes, removerFotosJaEnviadas, resumoArmazenamento,
} from './fotos';

const clone = (s: Estado) => JSON.parse(JSON.stringify(s)) as Estado;

const passagem = (id: string, nome: string): Passagem => ({
  id, nome, origem: 'Manaus', destino: 'Coari', tipo: 'rede', valor: 180,
  status: 'vendida', atualizadoEm: 0,
});

const carga = (id: string, nome: string, m3: number, zona: string | null): Carga => ({
  id, nome, destino: 'Coari', peso: 100, m3, tipo: 'caixa', zona,
  status: zona ? 'embarcado' : 'porto', atualizadoEm: 0,
});

describe('relógio lógico híbrido', () => {
  it('nunca anda para trás, mesmo com o relógio do aparelho atrasado', () => {
    const a = avancarRelogio(undefined, 'AP-A', 10_000);
    const b = avancarRelogio(a, 'AP-A', 5_000); // relógio voltou 5 s
    expect(b.t).toBe(10_000);
    expect(b.c).toBe(a.c + 1);
    expect(compararCarimbo(b, a)).toBeGreaterThan(0);
  });

  it('desempata aparelhos de forma determinística', () => {
    const a = { t: 100, c: 0, aparelho: 'AP-A' };
    const b = { t: 100, c: 0, aparelho: 'AP-B' };
    expect(compararCarimbo(a, b)).toBeLessThan(0);
    expect(compararCarimbo(b, a)).toBeGreaterThan(0);
  });

  it('quem viu o carimbo do outro vence mesmo com relógio atrasado', () => {
    const base = seed();
    // aparelho B com relógio 1 h adiantado bipa a carga
    const b = carimbarAlteracoes(base, {
      ...base, cargas: base.cargas.map((c) => (c.id === 'NG-1006' ? { ...c, status: 'embarcado' as const, zona: 'proa-bb' } : c)),
    }, 'AP-B', 3_600_000);
    // aparelho A recebe a cópia de B e depois corrige a mesma carga, com a
    // hora "certa" (bem menor): o relógio lógico faz a correção vencer
    const aRecebeu = mesclar(clone(base), b);
    const a = carimbarAlteracoes(aRecebeu, {
      ...aRecebeu, cargas: aRecebeu.cargas.map((c) => (c.id === 'NG-1006' ? { ...c, status: 'porto' as const, zona: null } : c)),
    }, 'AP-A', 2_000);
    const m = mesclar(a, b);
    expect(m.cargas.find((c) => c.id === 'NG-1006')!.status).toBe('porto');
    expect(mesclar(b, a).cargas.find((c) => c.id === 'NG-1006')!.status).toBe('porto');
  });
});

describe('carimbarAlteracoes', () => {
  it('carimba só o item e os grupos que mudaram', () => {
    const base = seed();
    const novo = carimbarAlteracoes(base, {
      ...base,
      etapa: 2,
      cargas: base.cargas.map((c) => (c.id === 'NG-1006' ? { ...c, nome: 'Encomendas (conferidas)' } : c)),
    }, 'AP-A', 50_000);
    expect(novo.cargas.find((c) => c.id === 'NG-1006')!.relogio?.aparelho).toBe('AP-A');
    expect(novo.cargas.find((c) => c.id === 'NG-1001')!.relogio).toBeUndefined();
    expect(novo.carimbos?.etapa?.t).toBe(50_000);
    expect(novo.carimbos?.combustivel).toBeUndefined();
  });

  it('sem mudança de conteúdo devolve o estado anterior', () => {
    const base = seed();
    expect(carimbarAlteracoes(base, { ...base }, 'AP-A', 50_000)).toBe(base);
  });
});

describe('junção de escalares com carimbo próprio', () => {
  it('combustível de um aparelho e etapa/régua de outro sobrevivem juntos', () => {
    const base = seed();
    const a = carimbarAlteracoes(base, {
      ...base, combustivel: { ...base.combustivel, rpm: 1500 },
    }, 'AP-A', 10_000);
    const b = carimbarAlteracoes(base, { ...base, etapa: 3, reguaHoje: 19.35, cenario: 'vazante' }, 'AP-B', 9_000);
    for (const m of [mesclar(a, b), mesclar(b, a)]) {
      expect(m.combustivel.rpm).toBe(1500);
      expect(m.etapa).toBe(3);
      expect(m.reguaHoje).toBe(19.35);
      expect(m.cenario).toBe('vazante');
    }
  });

  it('configuração vence pelo carimbo, com desempate por aparelho', () => {
    const base = seed();
    const a = carimbarAlteracoes(base, { ...base, config: { ...base.config, capPassageiros: 100 } }, 'AP-A', 10_000);
    const b = carimbarAlteracoes(base, { ...base, config: { ...base.config, capPassageiros: 90 } }, 'AP-B', 10_000);
    expect(mesclar(a, b).config.capPassageiros).toBe(90);
    expect(mesclar(b, a).config.capPassageiros).toBe(90);
  });

  it('empate exato de item é comutativo', () => {
    const base = seed();
    const a = clone(base);
    const b = clone(base);
    a.cargas[0] = { ...a.cargas[0], nome: 'Versão A', atualizadoEm: 100 };
    b.cargas[0] = { ...b.cargas[0], nome: 'Versão B', atualizadoEm: 100 };
    expect(mesclar(a, b).cargas[0].nome).toBe(mesclar(b, a).cargas[0].nome);
  });
});

describe('conflitos detectados na junção', () => {
  it('demonstração não tem conflito', () => {
    expect(detectarConflitos(seed())).toHaveLength(0);
  });

  it('venda offline nos dois aparelhos estoura a lotação e avisa, sem cancelar ninguém', () => {
    const base = seed();
    base.config.capPassageiros = 72; // 70 já vendidas no 1º trecho
    const a = carimbarAlteracoes(base, {
      ...base, passagens: [...base.passagens, passagem('PS-A1', 'Ana'), passagem('PS-A2', 'Beto')],
    }, 'AP-A', 10_000);
    const b = carimbarAlteracoes(base, {
      ...base, passagens: [...base.passagens, passagem('PS-B1', 'Caio'), passagem('PS-B2', 'Dora')],
    }, 'AP-B', 11_000);
    const { estado, conflitos } = mesclarComConflitos(a, b);
    expect(passagensAtivas(estado)).toHaveLength(74); // ninguém cancelado sozinho
    const lotacao = conflitos.filter((c) => c.tipo === 'lotacao');
    expect(lotacao).toHaveLength(1);
    const c = lotacao[0];
    if (c.tipo !== 'lotacao') throw new Error('tipo errado');
    expect(c.de).toBe('Manaus');
    expect(c.para).toBe('Coari');
    expect(c.excesso).toBe(2);
    // excedentes = últimas vendas (aparelho B, carimbo mais novo)
    expect(c.excedentes.map((e) => e.id).sort()).toEqual(['PS-B1', 'PS-B2']);
    expect(c.mensagem).toContain('Nenhuma passagem foi cancelada automaticamente');
  });

  it('estufagem offline nos dois aparelhos estoura a zona e avisa, sem mover carga', () => {
    const base = seed(); // proa-be tem 15 m³ de 30 m³
    const a = carimbarAlteracoes(base, {
      ...base, cargas: [...base.cargas, carga('NG-A1', 'Caixas A', 10, 'proa-be')],
    }, 'AP-A', 10_000);
    const b = carimbarAlteracoes(base, {
      ...base, cargas: [...base.cargas, carga('NG-B1', 'Caixas B', 10, 'proa-be')],
    }, 'AP-B', 11_000);
    const { estado, conflitos } = mesclarComConflitos(a, b);
    expect(estado.cargas.find((c) => c.id === 'NG-B1')!.zona).toBe('proa-be'); // não moveu
    const zonas = conflitos.filter((c) => c.tipo === 'zona');
    expect(zonas).toHaveLength(1);
    const z = zonas[0];
    if (z.tipo !== 'zona') throw new Error('tipo errado');
    expect(z.zona).toBe('proa-be');
    expect(z.excessoM3).toBe(5);
    expect(z.excedentes.map((e) => e.id)).toEqual(['NG-B1']);
    expect(z.mensagem).toContain('Nenhuma carga foi movida automaticamente');
  });
});

describe('conflito de configuração não descarta trabalho offline', () => {
  it('reverte só a configuração e mantém bipagem e venda', () => {
    const remoto = seed();
    const local = carimbarAlteracoes(remoto, {
      ...remoto,
      config: { ...remoto.config, capPassageiros: 999 }, // bilheteiro não pode
      cargas: remoto.cargas.map((c) => (c.id === 'NG-1006' ? { ...c, status: 'embarcado' as const, zona: 'proa-bb' } : c)),
      passagens: [...remoto.passagens, passagem('PS-NOVA', 'Novo passageiro')],
    }, 'AP-BILHETEIRO', 20_000);
    const { estado, avisos } = reverterNaoAutorizado(local, remoto);
    expect(estado.config.capPassageiros).toBe(remoto.config.capPassageiros);
    expect(estado.cargas.find((c) => c.id === 'NG-1006')!.status).toBe('embarcado');
    expect(estado.passagens.some((p) => p.id === 'PS-NOVA')).toBe(true);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain('foi mantido');
  });

  it('config revertida é exatamente a gravada no banco (sem padrões da migração)', () => {
    const remoto = seed();
    const configBruta = { ...remoto.config } as typeof remoto.config;
    delete (configBruta as Partial<typeof remoto.config>).metas; // gravada por versão antiga
    const local = carimbarAlteracoes(remoto, {
      ...remoto, config: { ...remoto.config, capPassageiros: 999 },
      passagens: [...remoto.passagens, passagem('PS-NOVA', 'Novo passageiro')],
    }, 'AP-BILHETEIRO', 20_000);
    const { estado } = reverterNaoAutorizado(local, remoto, configBruta);
    expect(estado.config).toBe(configBruta);
    expect(estado.passagens.some((p) => p.id === 'PS-NOVA')).toBe(true);
  });

  it('reverte fechamento sem permissão mantendo cargas e passagens', () => {
    const remoto = seed();
    const fechada = fecharViagem(clone(remoto), 30_000);
    const local = carimbarAlteracoes(fechada, {
      ...fechada, passagens: [passagem('PS-NOVA', 'Novo passageiro')],
    }, 'AP-CONFERENTE', 31_000);
    const { estado, avisos } = reverterNaoAutorizado(local, remoto);
    expect(estado.viagemId).toBe(remoto.viagemId); // viagem continua aberta
    expect(estado.historico).toEqual(remoto.historico);
    expect(estado.passagens.some((p) => p.id === 'PS-NOVA')).toBe(true);
    expect(avisos[0]).toContain('continua aberta');
  });
});

describe('viagem fechada em outro aparelho', () => {
  it('traz carga do porto trabalhada offline e avisa o que não entrou', () => {
    const base = seed();
    const vencedor = fecharViagem(clone(base), 5_000);
    const outro = clone(base);
    outro.cargas = outro.cargas.map((c) => {
      if (c.id === 'NG-1006') return { ...c, nome: 'Encomendas (conferidas offline)', atualizadoEm: 6_000 };
      if (c.id === 'NG-1005') {
        return {
          ...c, status: 'entregue' as const, zona: null, atualizadoEm: 6_000,
          canhoto: { recebidoPor: 'Seu Zé', quando: 6_000, assinatura: 'data:image/jpeg;base64,AA==' },
        };
      }
      return c;
    });
    outro.passagens = [...outro.passagens, { ...passagem('PS-TARDE', 'Vendido offline'), atualizadoEm: 6_000 }];
    outro.atualizadoEm = 6_000;
    const { estado, conflitos } = mesclarComConflitos(outro, vencedor);
    expect(estado.viagemId).toBe(vencedor.viagemId);
    expect(estado.cargas.find((c) => c.id === 'NG-1006')!.nome).toContain('offline');
    expect(estado.passagens.some((p) => p.id === 'PS-TARDE')).toBe(false);
    const aviso = conflitos.find((c) => c.tipo === 'viagem-fechada');
    expect(aviso).toBeDefined();
    if (aviso?.tipo !== 'viagem-fechada') throw new Error('tipo errado');
    expect(aviso.itensNaoLevados.join(' ')).toContain('NG-1005');
    expect(aviso.itensNaoLevados.join(' ')).toContain('PS-TARDE');
  });

  it('cópia antiga sem trabalho pós-fechamento não gera aviso', () => {
    const base = seed();
    const vencedor = fecharViagem(clone(base), 5_000);
    const { conflitos } = mesclarComConflitos(clone(base), vencedor);
    expect(conflitos.filter((c) => c.tipo === 'viagem-fechada')).toHaveLength(0);
  });
});

describe('compatibilidade com dados antigos', () => {
  it('JSON sem carimbos/fotoRef migra e mescla pelo atualizadoEm', () => {
    const antigo = JSON.parse(JSON.stringify(seed())) as Estado;
    const a = migrar(clone(antigo));
    const b = migrar(clone(antigo));
    b.cargas[0] = { ...b.cargas[0], nome: 'Editado no aparelho antigo', atualizadoEm: 999 };
    b.atualizadoEm = 999;
    expect(mesclar(a, b).cargas[0].nome).toBe('Editado no aparelho antigo');
    expect(a.carimbos).toEqual({});
  });

  it('migração preserva fotoRef e carimbos, e ignora carimbo torto', () => {
    const s = seed();
    s.cargas[0] = {
      ...s.cargas[0], status: 'entregue', zona: null,
      canhoto: { recebidoPor: 'Maria', quando: 123, fotoRef: 'emp/NG-1001/foto-123.jpg' },
    };
    s.carimbos = { etapa: { t: 10, c: 1, aparelho: 'AP-A' } };
    const m = migrar(JSON.parse(JSON.stringify(s)));
    expect(m.cargas[0].canhoto?.fotoRef).toBe('emp/NG-1001/foto-123.jpg');
    expect(m.carimbos?.etapa?.aparelho).toBe('AP-A');
    const torto = migrar({ ...JSON.parse(JSON.stringify(s)), carimbos: { etapa: 'ontem' }, relogio: 42 });
    expect(torto.carimbos).toEqual({});
    expect(torto.relogio).toBeUndefined();
  });
});

describe('fotos de canhoto fora do JSON', () => {
  const comFoto = (): Estado => {
    const s = seed();
    s.cargas[0] = {
      ...s.cargas[0], status: 'entregue', zona: null,
      canhoto: {
        recebidoPor: 'Maria', quando: 123,
        assinatura: 'data:image/jpeg;base64,QUJD',
        foto: 'data:image/jpeg;base64,QUJDRA==',
      },
    };
    return s;
  };

  it('caminho determinístico por empresa/carga, sanitizado', () => {
    expect(caminhoFotoCanhoto('emp-1', 'NG-1001', 123)).toBe('emp-1/NG-1001/foto-123.jpg');
    expect(caminhoFotoCanhoto('emp-1', 'NG/1001 x', 123)).toBe('emp-1/NG-1001-x/foto-123.jpg');
  });

  it('bytes do data URL e blob para upload', () => {
    expect(bytesDataUrl('data:image/jpeg;base64,QUJD')).toBe(3); // "ABC"
    expect(bytesDataUrl('data:image/jpeg;base64,QUJDRA==')).toBe(4); // "ABCD"
    const blob = dataUrlParaBlob('data:image/jpeg;base64,QUJD');
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(3);
  });

  it('foto pendente sai do JSON só depois de marcada como enviada', () => {
    const s = comFoto();
    expect(fotosPendentes(s)).toEqual([{ cargaId: 'NG-1001', quando: 123, foto: 'data:image/jpeg;base64,QUJDRA==' }]);
    const depois = aplicarFotoEnviada(s, 'NG-1001', 'emp/NG-1001/foto-123.jpg');
    expect(depois.cargas[0].canhoto?.foto).toBeUndefined();
    expect(depois.cargas[0].canhoto?.fotoRef).toBe('emp/NG-1001/foto-123.jpg');
    expect(depois.cargas[0].canhoto?.assinatura).toBeDefined(); // assinatura fica
    expect(fotosPendentes(depois)).toHaveLength(0);
    expect(JSON.stringify(depois).length).toBeLessThan(JSON.stringify(s).length);
  });

  it('limpeza de emergência só tira foto que já tem arquivo no Storage', () => {
    const s = comFoto();
    expect(removerFotosJaEnviadas(s)).toBe(s); // sem fotoRef: não apaga nada
    const comRef = aplicarFotoEnviada(s, 'NG-1001', 'emp/NG-1001/foto-123.jpg');
    comRef.cargas[0] = { ...comRef.cargas[0], canhoto: { ...comRef.cargas[0].canhoto!, foto: 'data:image/jpeg;base64,QUJD' } };
    expect(removerFotosJaEnviadas(comRef).cargas[0].canhoto?.foto).toBeUndefined();
  });

  it('resumo de armazenamento conta fotos e pendências', () => {
    const r = resumoArmazenamento(comFoto());
    expect(r.qtdFotosNoJson).toBe(1);
    expect(r.qtdPendentesEnvio).toBe(1);
    expect(r.bytesFotos).toBe(3 + 4);
    expect(r.tamanhoJson).toBeGreaterThan(0);
  });

  it('upload confirmado devolve a referência; falha mantém a foto no JSON', async () => {
    const s = comFoto();
    const ok = {
      storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    } as unknown as SupabaseClient;
    const r = await enviarFotosPendentes(ok, 'emp-1', s);
    expect(r.enviadas).toEqual([{ cargaId: 'NG-1001', fotoRef: 'emp-1/NG-1001/foto-123.jpg' }]);
    expect(r.falhas).toBe(0);

    const semBucket = {
      storage: { from: () => ({ upload: async () => ({ error: new Error('Bucket not found') }) }) },
    } as unknown as SupabaseClient;
    const r2 = await enviarFotosPendentes(semBucket, 'emp-1', s);
    expect(r2.enviadas).toHaveLength(0);
    expect(r2.falhas).toBe(1);
    expect(r2.erro).toContain('Bucket not found');
    expect(fotosPendentes(s)).toHaveLength(1); // continua no JSON (fallback)
  });
});

describe('convergência sem edição (eco do jsonb do Postgres)', () => {
  // O jsonb não preserva a ordem das chaves: grava ordenando por tamanho da
  // chave e depois lexicograficamente. Comparar o JSON puro fazia a cópia
  // local parecer sempre diferente da do banco e o app reenviava o mesmo
  // conteúdo para sempre (Salvando/Enviando/Sincronizado alternando).
  const jsonbRoundTrip = (x: any): any => {
    if (Array.isArray(x)) return x.map(jsonbRoundTrip);
    if (x && typeof x === 'object') {
      const out: any = {};
      for (const k of Object.keys(x).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))) {
        out[k] = jsonbRoundTrip(x[k]);
      }
      return out;
    }
    return x;
  };

  const estadoReal = (): Estado => estadoValido({
    versao: 3, viagemId: 'VG-ABC12', viagemNome: 'Viagem 1', saida: '2026-12-15T18:00',
    etapa: 1, cenario: 'seca', reguaHoje: 15.9,
    combustivel: { sentido: 'subindo', rpm: 1400, diesel: 7.2 },
    cargas: [1, 2, 3, 4].map((i) => ({
      id: `NG-AAAAA${i}`, recebedor: 'Cliente', nome: `Volume ${i}`, destino: 'Coari',
      peso: 100, m3: 0.5, tipo: 'caixa', zona: null, status: 'porto',
      atualizadoEm: 1_700_000_000_000, criadoEm: 1_700_000_000_000,
    })),
    passagens: [{ id: 'PS-1', nome: 'Passageiro', origem: 'Manaus', destino: 'Coari', tipo: 'rede', valor: 350, status: 'vendida', atualizadoEm: 1_700_000_000_000 }],
    historico: [],
    config: estadoVazio().config,
    atualizadoEm: 1_700_000_100_000,
  })!;

  it('jsonCanonico ignora a ordem das chaves, mas não o conteúdo', () => {
    expect(jsonCanonico({ b: 1, a: { d: 2, c: 3 } })).toBe(jsonCanonico({ a: { c: 3, d: 2 }, b: 1 }));
    expect(jsonCanonico({ a: 1 })).not.toBe(jsonCanonico({ a: 2 }));
    expect(jsonCanonico([1, 2])).not.toBe(jsonCanonico([2, 1])); // ordem de lista importa
    expect(jsonCanonico({ a: undefined, b: 1 })).toBe(jsonCanonico({ b: 1 }));
  });

  it('sem edição, puxar→mesclar não gera envio (zero reenvios)', () => {
    let local = estadoReal(); // ordem de chaves do app (localStorage)
    let db = jsonbRoundTrip(clone(local)); // mesmo conteúdo, ordem do jsonb
    let envios = 0;
    for (let rodada = 0; rodada < 6; rodada++) {
      const remoto = estadoValido(clone(db))!;
      const merged = mesclar(local, remoto);
      local = merged;
      if (jsonCanonico(merged) === jsonCanonico(remoto)) break;
      envios++;
      db = jsonbRoundTrip(clone(merged)); // enviar() + eco em tempo real
    }
    expect(envios).toBe(0);
  });

  it('edição real ainda é detectada e converge após um envio', () => {
    const base = estadoReal();
    const editado = carimbarAlteracoes(base, {
      ...base, cargas: base.cargas.map((c) => (c.id === 'NG-AAAAA1' ? { ...c, status: 'embarcado' as const, zona: 'proa-bb' } : c)),
    }, 'AP-A', 1_700_000_200_000);
    let local = editado;
    let db = jsonbRoundTrip(clone(base));
    let envios = 0;
    for (let rodada = 0; rodada < 6; rodada++) {
      const remoto = estadoValido(clone(db))!;
      const merged = mesclar(local, remoto);
      local = merged;
      if (jsonCanonico(merged) === jsonCanonico(remoto)) break;
      envios++;
      db = jsonbRoundTrip(clone(merged));
    }
    expect(envios).toBe(1);
    expect(local.cargas.find((c) => c.id === 'NG-AAAAA1')!.status).toBe('embarcado');
  });

  it('carimbarAlteracoes e secoesAlteradas ignoram só a ordem das chaves', () => {
    const base = estadoReal();
    const reordenado = estadoValido(jsonbRoundTrip(clone(base)))!;
    expect(carimbarAlteracoes(base, reordenado, 'AP-A', 1_700_000_200_000)).toBe(base);
    expect(secoesAlteradas(base, reordenado)).toEqual([]);
  });
});
