import { describe, expect, it } from 'vitest';
import {
  destinoDaNota, notaJaImportada, podeVerFinanceiro, produtoPadraoParaItem,
} from './domain';
import { lerXmlNFe, lotesDaNota } from './nfe';
import { chaveLocal } from './store';

const CHAVE = '13261212345678000195550010000001231000001234'; // 44 dígitos

function xmlNota(municipio = 'Tefé'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc><NFe><infNFe Id="NFe${CHAVE}">
  <ide><nNF>123</nNF></ide>
  <emit><xNome>Distribuidora Exemplo LTDA</xNome></emit>
  <dest><xNome>Mercadinho Central</xNome><enderDest><xMun>${municipio}</xMun></enderDest></dest>
  <det nItem="1"><prod><xProd>FARDO DE ARROZ 50KG</xProd><qCom>100</qCom><uCom>FD</uCom><vProd>9000</vProd></prod></det>
  <det nItem="2"><prod><xProd>SACA DE ACUCAR 50 KG</xProd><qCom>50</qCom><uCom>SC</uCom><vProd>4000</vProd></prod></det>
  <det nItem="3"><prod><xProd>TELHA DE FIBROCIMENTO 2,44M</xProd><qCom>200</qCom><uCom>UN</uCom><vProd>6000</vProd></prod></det>
  <transp><vol><pesoB>7500</pesoB></vol></transp>
</infNFe></NFe></nfeProc>`;
}

describe('casamento de produto da NF-e (bug do "de")', () => {
  it('item com "de" no nome não vira cimento', () => {
    expect(produtoPadraoParaItem('FARDO DE ARROZ 50KG')?.id).toBe('arroz50');
    expect(produtoPadraoParaItem('Saca de açúcar 50 kg')?.id).toBe('acucar50');
    expect(produtoPadraoParaItem('TELHA DE FIBROCIMENTO')?.id).toBe('telha');
    expect(produtoPadraoParaItem('Botijão de gás 13 kg')?.id).toBe('gas13');
    expect(produtoPadraoParaItem('TIJOLO CERAMICO MILHEIRO')?.id).toBe('tijolo');
  });
  it('cimento casa com cimento e o peso no nome desempata 25 x 50', () => {
    expect(produtoPadraoParaItem('SACA DE CIMENTO 50KG')?.id).toBe('cimento50');
    expect(produtoPadraoParaItem('Cimento CP-II 25 kg')?.id).toBe('cimento25');
    expect(produtoPadraoParaItem('CIMENTO')?.id).toBe('cimento50');
  });
  it('produto fora do catálogo não casa com nada', () => {
    expect(produtoPadraoParaItem('CAIXA DE OLEO DE SOJA')).toBeNull();
    expect(produtoPadraoParaItem('')).toBeNull();
  });
});

describe('leitura e lotes da NF-e', () => {
  it('lê chave de 44 dígitos, número, município e itens', () => {
    const nf = lerXmlNFe(xmlNota());
    expect(nf.chave).toBe(CHAVE);
    expect(nf.numero).toBe('123');
    expect(nf.municipioDestino).toBe('Tefé');
    expect(nf.itens).toHaveLength(3);
  });
  it('lotes guardam a chave, o destino e a cubagem do produto certo', () => {
    const lotes = lotesDaNota(lerXmlNFe(xmlNota()), 'Tefé', 1000);
    expect(lotes).toHaveLength(3);
    expect(lotes.every((l) => l.chaveNFe === CHAVE)).toBe(true);
    expect(lotes.every((l) => l.notaFiscal === 'NF 123')).toBe(true);
    expect(lotes.every((l) => l.destino === 'Tefé' && l.status === 'porto')).toBe(true);
    const arroz = lotes[0];
    expect(arroz.tipo).toBe('fardo');
    expect(arroz.m3).toBeCloseTo(100 * 0.07); // cubagem do arroz, não a do cimento
    expect(lotes[2].tipo).toBe('frágil'); // telha
  });
  it('importação duplicada do mesmo XML é detectada pela chave', () => {
    const lotes = lotesDaNota(lerXmlNFe(xmlNota()), 'Tefé', 1000);
    expect(notaJaImportada(lotes, CHAVE)).toBe(true);
    expect(notaJaImportada(lotes, '99999999999999999999999999999999999999999999')).toBe(false);
    expect(notaJaImportada([], CHAVE)).toBe(false);
    expect(notaJaImportada(lotes, '123')).toBe(false); // número sozinho não trava
  });
});

describe('destino da nota x rota', () => {
  const rota = ['Coari', 'Tefé', 'Tabatinga'];
  it('casa município com a parada, ignorando acento e caixa', () => {
    expect(destinoDaNota('Tefé', rota)).toBe('Tefé');
    expect(destinoDaNota('TEFE', rota)).toBe('Tefé');
    expect(destinoDaNota('coari', rota)).toBe('Coari');
  });
  it('município fora da rota não casa', () => {
    expect(destinoDaNota('Manaus', rota)).toBeNull();
    expect(destinoDaNota('Fonte Boa', rota)).toBeNull();
    expect(destinoDaNota('', rota)).toBeNull();
  });
});

describe('isolamento e permissões', () => {
  it('demonstração usa chave local própria, diferente da conta', () => {
    expect(chaveLocal(null)).not.toBe(chaveLocal('empresa-1'));
    expect(chaveLocal(null)).not.toContain('empresa');
  });
  it('resultado financeiro só para quem vê o DRE', () => {
    expect(podeVerFinanceiro('dono')).toBe(true);
    expect(podeVerFinanceiro('comandante')).toBe(false);
    expect(podeVerFinanceiro('conferente')).toBe(false);
    expect(podeVerFinanceiro('bilheteiro')).toBe(false);
  });
});
