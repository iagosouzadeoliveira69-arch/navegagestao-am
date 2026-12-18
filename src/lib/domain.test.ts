import { describe, expect, it } from 'vitest';
import {
  avaliarEstufagem, calcDRE, cargasAtivas, dieselViagem, embarcadas, fecharViagem, lotacaoTrechos, mesclar,
  migrar, pesoTotalKg, precoPassagem, seed, sugerirZona, vagasEntre, violacoesLIFO, type Estado,
} from './domain';
import { larguras, simbolos } from './code128';

const clone = (s: Estado) => JSON.parse(JSON.stringify(s)) as Estado;

describe('estufagem', () => {
  it('demonstração começa sem violação LIFO', () => {
    expect(violacoesLIFO(seed())).toHaveLength(0);
  });
  it('detecta carga de Coari no fundo atrás de carga de Tabatinga', () => {
    const s = seed();
    s.cargas.find((c) => c.id === 'NG-1005')!.zona = 'popa-be';
    s.cargas.find((c) => c.id === 'NG-1002')!.zona = 'proa-bb';
    expect(violacoesLIFO(s).length).toBeGreaterThan(0);
  });
  it('sugere proa para a primeira parada e popa para a última', () => {
    const s = seed();
    expect(sugerirZona(s, { destino: 'Coari', m3: 1 })).toMatch(/^proa/);
    expect(sugerirZona(s, { destino: 'Tabatinga', m3: 1 })).toMatch(/^popa/);
  });
  it('não sugere zona sem espaço nem que quebre a ordem LIFO', () => {
    const s = seed();
    // 150 m³ não cabe em zona nenhuma (120 m³ cada)
    expect(sugerirZona(s, { destino: 'Coari', m3: 150 })).toBeNull();
    // posicionar tudo nunca estoura zona nem cria violação
    let s2 = s;
    for (const c of cargasAtivas(s).filter((x) => !x.zona).sort((a, b) => b.m3 - a.m3)) {
      const z = sugerirZona(s2, c);
      if (z) s2 = { ...s2, cargas: s2.cargas.map((x) => (x.id === c.id ? { ...x, zona: z, status: 'embarcado' as const } : x)) };
    }
    const av = avaliarEstufagem(s2);
    expect(av.zonasCheias).toHaveLength(0);
    expect(av.viol).toHaveLength(0);
  });
  it('não aprova estufagem desequilibrada', () => {
    const s = seed();
    s.cargas.forEach((c) => { if (c.zona) c.zona = c.zona.replace('-be', '-bb'); });
    const av = avaliarEstufagem(s);
    expect(av.eq.dif).toBeGreaterThan(10);
    expect(av.aprovada).toBe(false);
  });
});

describe('peso e DRE', () => {
  it('carga entregue sai do peso a bordo mas continua no frete', () => {
    const s = seed();
    const antes = pesoTotalKg(s);
    const freteAntes = calcDRE(s).receitas[0][1];
    const c = s.cargas.find((x) => x.id === 'NG-1005')!;
    c.status = 'entregue';
    c.zona = null;
    expect(pesoTotalKg(s)).toBe(antes - c.peso);
    expect(calcDRE(s).receitas[0][1]).toBe(freteAntes);
  });
  it('diesel do DRE usa o peso real embarcado, não o controle do simulador', () => {
    const s = seed();
    const a = dieselViagem(s).custo;
    s.combustivel.pesoSimT = 5; // mexer no simulador não muda o DRE
    expect(dieselViagem(s).custo).toBe(a);
    s.cargas.forEach((c) => { c.zona = null; c.status = 'porto'; });
    expect(dieselViagem(s).custo).toBeLessThan(a);
  });
  it('diesel real substitui a estimativa quando os litros são informados', () => {
    const s = seed();
    s.combustivel.litrosAbastecidos = 5000;
    const d = dieselViagem(s);
    expect(d.real).toBe(true);
    expect(d.custo).toBeCloseTo(5000 * s.combustivel.diesel);
  });
  it('passagens entram na receita e cancelada não conta', () => {
    const s = seed();
    const r = calcDRE(s).receitas.find((x) => x[0].includes('Passagens'))![1];
    s.passagens[0].status = 'cancelada';
    expect(calcDRE(s).receitas.find((x) => x[0].includes('Passagens'))![1]).toBe(r - s.passagens[0].valor);
  });
});

describe('passagens por trecho', () => {
  it('conta passageiro só nos trechos que ele percorre', () => {
    const s = seed();
    const t = lotacaoTrechos(s);
    expect(t[0].qtd).toBe(450);
    expect(t[1].qtd).toBe(450 - 60);
    expect(t[2].qtd).toBe(320);
    expect(t[3].qtd).toBe(185);
  });
  it('bloqueia venda quando algum trecho lota', () => {
    const s = seed();
    s.config.capPassageiros = 450;
    expect(vagasEntre(s, 'Manaus', 'Tefé')).toBe(0);
    expect(vagasEntre(s, 'Coari', 'Tabatinga')).toBe(60);
  });
  it('preço proporcional ao trecho', () => {
    const s = seed();
    expect(precoPassagem(s, 'Coari', 'Tefé', 'rede')).toBe(110);
  });
});

describe('sincronização', () => {
  it('junta alterações de dois aparelhos sem perder nenhuma', () => {
    const base = seed();
    const a = clone(base);
    const b = clone(base);
    a.cargas[5] = { ...a.cargas[5], status: 'embarcado', zona: 'proa-be', atualizadoEm: 100 };
    a.atualizadoEm = 100;
    b.passagens.push({ id: 'PS-NOVA', nome: 'Novo', origem: 'Manaus', destino: 'Coari', tipo: 'rede', valor: 180, status: 'vendida', atualizadoEm: 200 });
    b.atualizadoEm = 200;
    const m = mesclar(a, b);
    expect(m.cargas[5].status).toBe('embarcado');
    expect(m.passagens.some((p) => p.id === 'PS-NOVA')).toBe(true);
  });
  it('viagem fechada em outro aparelho vence', () => {
    const a = seed();
    const fechada = fecharViagem(clone(a), 500);
    expect(mesclar(a, fechada).viagemId).toBe(fechada.viagemId);
    expect(mesclar(fechada, a).viagemId).toBe(fechada.viagemId);
  });
});

describe('fechamento e migração', () => {
  it('fechar viagem guarda resumo e leva só o que ficou no porto', () => {
    const s = seed();
    const porto = cargasAtivas(s).filter((c) => c.status === 'porto').length;
    const n = fecharViagem(s);
    expect(n.historico[0].id).toBe(s.viagemId);
    expect(n.cargas).toHaveLength(porto);
    expect(embarcadas(n)).toHaveLength(0);
    expect(n.passagens).toHaveLength(0);
  });
  it('migra dados do protótipo antigo (v2) tirando entregue do porão', () => {
    const v2 = { etapa: 2, cenario: 'seca', cargas: [{ id: 'NG-1', nome: 'x', destino: 'Coari', peso: 10, m3: 1, tipo: 'caixa', zona: 'proa-bb', status: 'entregue' }] };
    const s = migrar(v2);
    expect(s.versao).toBe(3);
    expect(s.cenario).toBe('seca');
    expect(s.cargas[0].zona).toBeNull();
  });
});

describe('código de barras Code 128', () => {
  it('calcula o dígito verificador (PJJ123C = 55, conferido com a biblioteca python-barcode)', () => {
    const sy = simbolos('PJJ123C');
    expect(sy[0]).toBe(104);
    expect(sy[sy.length - 2]).toBe(55);
    expect(sy[sy.length - 1]).toBe(106);
  });
  it('gera exatamente as barras da biblioteca de referência', () => {
    const w = larguras('NG-7K2P9Q');
    let bits = '';
    w.forEach((n, i) => { bits += (i % 2 === 0 ? '1' : '0').repeat(n); });
    expect(bits).toBe('11010010000101110001101101000100010011011100111011011101011000111011001110010111011101101110010110011010001110110001001001100011101011');
  });
  it('cada símbolo tem 11 módulos (parada 13)', () => {
    const w = larguras('NG-7K2P9Q');
    const n = simbolos('NG-7K2P9Q').length;
    expect(w.reduce((a, b) => a + b, 0)).toBe((n - 1) * 11 + 13);
  });
});
