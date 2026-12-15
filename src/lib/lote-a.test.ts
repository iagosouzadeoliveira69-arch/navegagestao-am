import { describe, expect, it } from 'vitest';
import {
  errosDoEstado, estadoValido, estadoVazio, migrar, novoCodigo, novoCodigoUnico,
  podeAlterarSecao, secoesAlteradas, seed,
} from './domain';
import { lotesDaNota, type NotaFiscal } from './nfe';

describe('Lote A — estado inválido nunca vira demonstração', () => {
  it('seed e estado vazio são válidos', () => {
    expect(errosDoEstado(seed())).toEqual([]);
    expect(errosDoEstado(estadoVazio())).toEqual([]);
    expect(estadoValido(seed())?.cargas.length).toBeGreaterThan(0);
  });

  it('lixo, versão desconhecida e listas erradas são recusados', () => {
    for (const raw of [null, undefined, 42, 'x', [], { versao: 99, cargas: [] },
      { ...estadoVazio(), cargas: 'não' }, { ...estadoVazio(), etapa: 9 },
      { ...estadoVazio(), cenario: 'enchente' }]) {
      expect(estadoValido(raw)).toBeNull();
      const m = migrar(raw);
      expect(m.cargas).toEqual([]); // vazio, sem as cargas de exemplo do seed
      expect(m.viagemId).not.toBe('VG-DEMO1');
    }
  });

  it('carga inválida e código duplicado na empresa são recusados', () => {
    const s = estadoVazio();
    const carga = {
      id: 'NG-ABCDEFGHIJ', nome: 'Arroz', destino: 'Coari', peso: 10, m3: 1,
      tipo: 'fardo' as const, zona: null, status: 'porto' as const, atualizadoEm: 1,
    };
    expect(errosDoEstado({ ...s, cargas: [carga, { ...carga }] }).join(' ')).toMatch(/duplicado/);
    expect(errosDoEstado({ ...s, cargas: [{ ...carga, peso: -1 }] }).length).toBeGreaterThan(0);
    expect(errosDoEstado({ ...s, cargas: [{ ...carga, status: 'sumiu' }] }).length).toBeGreaterThan(0);
    expect(estadoValido({ ...s, cargas: [carga] })).not.toBeNull();
  });

  it('backup v2 válido continua migrando', () => {
    const v2 = { etapa: 2, cenario: 'seca', cargas: [{ id: 'NG-1', nome: 'x', destino: 'Coari', peso: 10, m3: 1, tipo: 'caixa', zona: 'proa-bb', status: 'entregue' }] };
    expect(estadoValido(v2)?.versao).toBe(3);
  });
});

describe('Lote A — papel por seção (espelho da trigger)', () => {
  it('cada papel só altera as suas seções', () => {
    expect(podeAlterarSecao('dono', 'config')).toBe(true);
    expect(podeAlterarSecao('comandante', 'config')).toBe(false);
    expect(podeAlterarSecao('comandante', 'combustivel')).toBe(true);
    expect(podeAlterarSecao('comandante', 'cargas')).toBe(false);
    expect(podeAlterarSecao('conferente', 'cargas')).toBe(true);
    expect(podeAlterarSecao('conferente', 'passagens')).toBe(false);
    expect(podeAlterarSecao('bilheteiro', 'passagens')).toBe(true);
    expect(podeAlterarSecao('bilheteiro', 'historico')).toBe(false);
    expect(podeAlterarSecao('bilheteiro', 'secao-nova-desconhecida')).toBe(false);
  });

  it('secoesAlteradas aponta só o que mudou, incluindo chave nova', () => {
    const a = estadoVazio();
    const b = { ...a, etapa: 2, atualizadoEm: 5 };
    expect(secoesAlteradas(a, b).sort()).toEqual(['atualizadoEm', 'etapa']);
    const c = { ...a, campoNovo: 1 } as typeof a;
    expect(secoesAlteradas(a, c)).toEqual(['campoNovo']);
  });
});

describe('Lote A — código de rastreio longo e único', () => {
  it('código de carga tem 10 caracteres após o prefixo', () => {
    expect(novoCodigo('NG')).toMatch(/^NG-[A-Z0-9]{10}$/);
  });

  it('novoCodigoUnico não repete código já usado na empresa', () => {
    const usados = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const cod = novoCodigoUnico('NG', usados);
      expect(usados.has(cod)).toBe(false);
      usados.add(cod);
    }
  });

  it('lotes da NF-e nascem com código longo e sem colidir com os existentes', () => {
    const nota: NotaFiscal = {
      chave: '1'.repeat(44), numero: '123', emitente: 'E', destinatario: 'D',
      municipioDestino: 'Coari', pesoBrutoKg: 100, pesoLiquidoKg: 100, quantidadeVolumes: 4, volumes: [],
      itens: [
        { nome: 'Saca de cimento 50 kg', quantidade: 2, unidade: 'SC', pesoKg: 100, pesoFonte: 'catalogo', conferir: false },
        { nome: 'Fardo de arroz 50 kg', quantidade: 2, unidade: 'FD', pesoKg: 100, pesoFonte: 'catalogo', conferir: false },
      ],
    };
    const existentes = ['NG-1001'];
    const lotes = lotesDaNota(nota, 'Coari', 123, undefined, undefined, existentes);
    for (const l of lotes) expect(l.id).toMatch(/^NG-[A-Z0-9]{10}$/);
    expect(new Set(lotes.map((l) => l.id)).size).toBe(lotes.length);
    expect(lotes.some((l) => existentes.includes(l.id))).toBe(false);
  });
});
