import { describe, expect, it } from 'vitest';
import {
  avaliarQuantidadeLote, catalogoProdutos, catalogoValido, configPadrao, dividirLote,
  entregarQuantidade, migrar, ocorrenciaQuantidade, produtoPadraoParaItem, seed,
  type Carga,
} from './domain';
import { fatorPesoUnidade, lerXmlNFe, lotesDaNota, pesoEmbutidoNoNome } from './nfe';

const CHAVE = '13261212345678000195550010000001231000001234';

function xml(itens: string, transp = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc><NFe><infNFe Id="NFe${CHAVE}">
  <ide><nNF>456</nNF></ide>
  <emit><xNome>Fornecedor Exemplo</xNome></emit>
  <dest><xNome>Cliente Exemplo</xNome><enderDest><xMun>Tefé</xMun></enderDest></dest>
  ${itens}
  ${transp}
</infNFe></NFe></nfeProc>`;
}
const det = (n: number, nome: string, qtd: number, un: string, valor = 1000) =>
  `<det nItem="${n}"><prod><xProd>${nome}</xProd><qCom>${qtd}</qCom><uCom>${un}</uCom><vProd>${valor}</vProd></prod></det>`;

describe('NF-e: volumes e unidade (Lote C)', () => {
  it('soma pesoB/pesoL/qVol de TODOS os <vol>, não só do primeiro', () => {
    const nf = lerXmlNFe(xml(
      det(1, 'PRODUTO GENERICO', 10, 'CX'),
      `<transp>
         <vol><qVol>6</qVol><esp>CAIXAS</esp><pesoL>580</pesoL><pesoB>600</pesoB></vol>
         <vol><qVol>4</qVol><esp>CAIXAS</esp><pesoL>390</pesoL><pesoB>400</pesoB></vol>
       </transp>`,
    ));
    expect(nf.volumes).toHaveLength(2);
    expect(nf.pesoBrutoKg).toBe(1000);
    expect(nf.pesoLiquidoKg).toBe(970);
    expect(nf.quantidadeVolumes).toBe(10);
    expect(nf.itens[0].pesoKg).toBe(1000); // item único recebe o total dos volumes
    expect(nf.itens[0].conferir).toBe(true); // rateio: conferir
  });

  it('item vendido em KG: quantidade já é o peso, "50kg" do nome não multiplica', () => {
    const nf = lerXmlNFe(xml(det(1, 'ARROZ TIPO 1 50KG', 5000, 'KG')));
    expect(nf.itens[0].pesoKg).toBe(5000); // não 250.000
    expect(nf.itens[0].pesoFonte).toBe('unidade');
    expect(nf.itens[0].conferir).toBe(false);
    const lotes = lotesDaNota(nf, 'Tefé', 1000);
    expect(lotes[0].peso).toBe(5000);
    expect(lotes[0].m3).toBeCloseTo(100 * 0.07); // 5000 kg ÷ 50 kg/fardo = 100 fardos
    expect(lotes[0].conferir).toBeUndefined();
  });

  it('unidades G e T também são peso; UN/SC/FD são contáveis', () => {
    expect(fatorPesoUnidade('KG')).toBe(1);
    expect(fatorPesoUnidade('g')).toBe(0.001);
    expect(fatorPesoUnidade('TON')).toBe(1000);
    expect(fatorPesoUnidade('UN')).toBeNull();
    expect(fatorPesoUnidade('SC')).toBeNull();
    const nf = lerXmlNFe(xml(det(1, 'TEMPERO 500G', 2000, 'G') + det(2, 'SAL GROSSO', 2, 'T')));
    expect(nf.itens[0].pesoKg).toBe(2);
    expect(nf.itens[1].pesoKg).toBe(2000);
  });

  it('peso embutido no nome multiplica só unidade contável, inclusive caixa 12x1kg', () => {
    expect(pesoEmbutidoNoNome('SACA 50KG')).toBe(50);
    expect(pesoEmbutidoNoNome('LEITE CAIXA 12X1KG')).toBe(12);
    expect(pesoEmbutidoNoNome('OLEO 900ML')).toBeNull();
    const nf = lerXmlNFe(xml(det(1, 'LEITE INTEGRAL CAIXA 12X1KG', 100, 'CX')));
    expect(nf.itens[0].pesoKg).toBe(1200);
    expect(nf.itens[0].pesoFonte).toBe('nome');
  });

  it('total dos volumes reconcilia estimativas pela estimativa, não pelo valor (vProd)', () => {
    // arroz estimado 100×50=5000 (barato), telha 100×18=1800 (cara);
    // total medido 3400 = metade das estimativas → cada um cai pela metade,
    // mesmo a telha valendo 10× mais (rateio por valor daria ~3090 p/ telha)
    const nf = lerXmlNFe(xml(
      det(1, 'FARDO DE ARROZ 50KG', 100, 'FD', 1000) + det(2, 'TELHA DE FIBROCIMENTO', 100, 'UN', 10000),
      '<transp><vol><qVol>200</qVol><pesoB>3400</pesoB></vol></transp>',
    ));
    expect(nf.itens[0].pesoKg).toBeCloseTo(2500);
    expect(nf.itens[1].pesoKg).toBeCloseTo(900);
    expect(nf.itens[0].pesoFonte).toBe('volumes');
    expect(nf.itens[0].conferir).toBe(true); // divergência grande da estimativa
  });

  it('item em KG não é reescalado pelos volumes; restante vai p/ estimados', () => {
    const nf = lerXmlNFe(xml(
      det(1, 'ARROZ 50KG', 2000, 'KG') + det(2, 'SACA DE CIMENTO 50KG', 100, 'SC'),
      '<transp><vol><qVol>140</qVol><pesoB>6000</pesoB></vol></transp>',
    ));
    expect(nf.itens[0].pesoKg).toBe(2000); // exato, intocado
    expect(nf.itens[1].pesoKg).toBe(4000); // 6000 - 2000
  });

  it('tijolo vendido em UN vira milheiro na estimativa (não 5000 × 1800 kg)', () => {
    const nf = lerXmlNFe(xml(det(1, 'TIJOLO CERAMICO', 5000, 'UN')));
    expect(nf.itens[0].pesoKg).toBe(9000); // 5 milheiros × 1800
    const lotes = lotesDaNota(nf, 'Tefé', 1000);
    expect(lotes[0].m3).toBeCloseTo(5 * 1.1);
  });

  it('item leve mantém peso/cubagem reais; sem peso nasce 0 + conferir, sem inventar 1 kg', () => {
    const leve = lerXmlNFe(xml(det(1, 'REMEDIO CAIXA 0,4KG', 1, 'CX')));
    expect(leve.itens[0].pesoKg).toBe(0.4); // não arredonda p/ 0 nem p/ 1
    const loteLeve = lotesDaNota(leve, 'Tefé', 1000)[0];
    expect(loteLeve.peso).toBe(0.4);
    expect(loteLeve.m3).toBeCloseTo(0.001); // 0,4 × 0,0015 = 0,0006 → 0,001, não 0,01

    const semPeso = lerXmlNFe(xml(det(1, 'PRODUTO MISTERIOSO', 10, 'CX')));
    expect(semPeso.itens[0].pesoKg).toBe(0);
    expect(semPeso.itens[0].conferir).toBe(true);
    const lote = lotesDaNota(semPeso, 'Tefé', 1000)[0];
    expect(lote.peso).toBe(0); // nada de max(peso, 1)
    expect(lote.m3).toBe(0); // nada de max(m3, 0.01)
    expect(lote.conferir).toBe(true);
    expect(lote.conferirMotivo).toMatch(/pesar/i);
  });

  it('sem pesoB usa pesoL dos volumes como total', () => {
    const nf = lerXmlNFe(xml(
      det(1, 'PRODUTO GENERICO', 10, 'CX'),
      '<transp><vol><qVol>10</qVol><pesoL>250</pesoL></vol></transp>',
    ));
    expect(nf.pesoBrutoKg).toBe(0);
    expect(nf.itens[0].pesoKg).toBe(250);
  });
});

const lote400 = (): Carga => ({
  id: 'NG-LOTE1', nome: 'Saca de cimento 50 kg', destino: 'Tefé', peso: 20000, m3: 14,
  tipo: 'pesada', zona: 'popa-bb', status: 'embarcado', quantidade: 400, unidade: 'sacas',
  atualizadoEm: 1, criadoEm: 1,
});

describe('lote divisível (Lote C)', () => {
  it('divide entre zonas com peso/cubagem proporcionais e soma exata', () => {
    const r = dividirLote([lote400()], 'NG-LOTE1', 150, { zona: 'proa-be', status: 'embarcado' }, 2000, () => 'NG-PARTE');
    expect(r).not.toBeNull();
    expect(r!.separada).toMatchObject({ id: 'NG-PARTE', quantidade: 150, peso: 7500, zona: 'proa-be', lotePaiId: 'NG-LOTE1' });
    expect(r!.separada.m3).toBeCloseTo(5.25);
    expect(r!.restante).toMatchObject({ quantidade: 250, peso: 12500, zona: 'popa-bb' });
    expect(r!.restante.peso + r!.separada.peso).toBe(20000);
    expect(r!.restante.m3 + r!.separada.m3).toBeCloseTo(14);
    expect(r!.cargas).toHaveLength(2);
  });

  it('divisão inválida devolve null (zero, total, acima do total, inexistente)', () => {
    expect(dividirLote([lote400()], 'NG-LOTE1', 0)).toBeNull();
    expect(dividirLote([lote400()], 'NG-LOTE1', 400)).toBeNull();
    expect(dividirLote([lote400()], 'NG-LOTE1', 401)).toBeNull();
    expect(dividirLote([lote400()], 'NG-XXXX', 10)).toBeNull();
  });

  it('entrega parcial: parte entregue com canhoto próprio, restante segue embarcado', () => {
    const cn = { recebidoPor: 'Maria', quando: 3000, assinatura: 'data:image/jpeg;base64,x' };
    const r = entregarQuantidade([lote400()], 'NG-LOTE1', 380, cn, 3000);
    expect(r).not.toBeNull();
    expect(r!.entregue.status).toBe('entregue');
    expect(r!.entregue.zona).toBeNull();
    expect(r!.entregue.quantidade).toBe(380);
    expect(r!.entregue.canhoto?.quantidade).toBe(380);
    expect(r!.restante).toMatchObject({ quantidade: 20, status: 'embarcado', zona: 'popa-bb' });
    expect(r!.entregue.peso + r!.restante!.peso).toBe(20000);
  });

  it('entrega total não cria parte nova; acima do total é recusada', () => {
    const cn = { recebidoPor: 'Maria', quando: 3000 };
    const r = entregarQuantidade([lote400()], 'NG-LOTE1', 400, cn, 3000);
    expect(r!.restante).toBeNull();
    expect(r!.cargas).toHaveLength(1);
    expect(r!.entregue.canhoto?.quantidade).toBe(400);
    expect(entregarQuantidade([lote400()], 'NG-LOTE1', 401, cn)).toBeNull();
  });

  it('avaria/recusa parcial: só a parte afetada entra em ocorrência', () => {
    const r = ocorrenciaQuantidade([lote400()], 'NG-LOTE1', 15, 'Avaria (volume danificado)', 4000);
    expect(r!.afetada.status).toBe('ocorrencia');
    expect(r!.afetada.quantidade).toBe(15);
    expect(r!.afetada.ocorrencia).toContain('15 de 400 sacas');
    expect(r!.afetada.zona).toBe('popa-bb'); // continua a bordo
    expect(r!.restante).toMatchObject({ quantidade: 385, status: 'embarcado' });
    const recusada = ocorrenciaQuantidade([lote400()], 'NG-LOTE1', 400, 'Recusado pelo recebedor', 4000);
    expect(recusada!.restante).toBeNull();
    expect(recusada!.afetada.status).toBe('ocorrencia');
  });
});

describe('catálogo editável na config (Lote C)', () => {
  it('config padrão já traz o catálogo; edição do dono é usada no casamento', () => {
    const cfg = configPadrao();
    expect(cfg.produtos.length).toBeGreaterThan(5);
    cfg.produtos = cfg.produtos.map((x) => (x.id === 'cimento50' ? { ...x, pesoKg: 42 } : x));
    cfg.produtos.push({
      id: 'farinha', nome: 'Saca de farinha 40 kg', unidade: 'sacas', pesoKg: 40,
      m3: 0.08, tipo: 'fardo', palavrasChave: ['farinha'], tetoQuantidade: 800,
    });
    const catalogo = catalogoProdutos(cfg);
    expect(produtoPadraoParaItem('FARINHA DE MANDIOCA', catalogo)?.id).toBe('farinha');
    expect(produtoPadraoParaItem('FARINHA DE MANDIOCA')?.id).toBeUndefined(); // padrão não tem
    const nf = lerXmlNFe(xml(det(1, 'SACA DE FARINHA', 100, 'SC')), catalogo);
    expect(nf.itens[0].pesoKg).toBe(4000);
    expect(nf.itens[0].pesoFonte).toBe('catalogo');
  });

  it('migração: config antiga sem catálogo ganha o padrão; catálogo inválido é descartado', () => {
    const antigo = JSON.parse(JSON.stringify(seed()));
    delete antigo.config.produtos;
    delete antigo.config.limiteQuantidadeLote;
    const m1 = migrar(antigo);
    expect(m1.config.produtos.length).toBeGreaterThan(5);
    expect(m1.config.limiteQuantidadeLote).toBe(1000);

    const invalido = JSON.parse(JSON.stringify(seed()));
    invalido.config.produtos = [{ id: 'x' }];
    expect(migrar(invalido).config.produtos.some((x) => x.id === 'cimento50')).toBe(true);

    const editado = JSON.parse(JSON.stringify(seed()));
    editado.config.produtos = editado.config.produtos.filter((x: { id: string }) => x.id !== 'telha');
    const m3 = migrar(editado);
    expect(m3.config.produtos.some((x) => x.id === 'telha')).toBe(false); // edição preservada
    expect(m3.config.produtos.some((x) => x.id === 'outro')).toBe(true);
  });

  it('catalogoValido garante o item "outro" e rejeita lixo', () => {
    expect(catalogoValido(null)).toBeNull();
    expect(catalogoValido([])).toBeNull();
    expect(catalogoValido([{ id: 'a', nome: 'A', pesoKg: -1, m3: 0 }])).toBeNull();
    const v = catalogoValido([{ id: 'a', nome: 'A', unidade: 'un', pesoKg: 1, m3: 0.1, tipo: 'caixa', palavrasChave: ['a'] }]);
    expect(v?.some((x) => x.id === 'outro')).toBe(true);
  });
});

describe('alerta/teto de quantidade absurda (Lote C)', () => {
  const cimento = () => catalogoProdutos(configPadrao()).find((x) => x.id === 'cimento50')!;

  it('400 sacas passa; 2.000 alerta; 4.000 (zero a mais) bloqueia', () => {
    expect(avaliarQuantidadeLote({ quantidade: 400, produto: cimento() }).nivel).toBe('ok');
    expect(avaliarQuantidadeLote({ quantidade: 2000, produto: cimento() }).nivel).toBe('alerta');
    const bloqueio = avaliarQuantidadeLote({ quantidade: 4000, produto: cimento() });
    expect(bloqueio.nivel).toBe('bloqueio');
    expect(bloqueio.motivos[0]).toMatch(/teto/i);
  });

  it('dono pode subir o teto no catálogo e o limite da config vale sem teto próprio', () => {
    const prod = { ...cimento(), tetoQuantidade: 5000 };
    expect(avaliarQuantidadeLote({ quantidade: 4000, produto: prod }).nivel).toBe('ok');
    expect(avaliarQuantidadeLote({ quantidade: 1500, produto: null, limiteConfig: 1000 }).nivel).toBe('alerta');
    expect(avaliarQuantidadeLote({ quantidade: 500, produto: null, limiteConfig: 1000 }).nivel).toBe('ok');
  });

  it('peso/cubagem acima da viagem alertam mesmo com quantidade sã', () => {
    const r = avaliarQuantidadeLote({
      quantidade: 100, produto: cimento(), pesoKg: 70000, limiteKgViagem: 60000,
      m3: 200, capM3Viagem: 180,
    });
    expect(r.nivel).toBe('alerta');
    expect(r.motivos).toHaveLength(2);
  });

  it('item da NF-e acima do teto nasce marcado conferir', () => {
    const nf = lerXmlNFe(xml(det(1, 'SACA DE CIMENTO 50KG', 4000, 'SC')));
    const lote = lotesDaNota(nf, 'Tefé', 1000)[0];
    expect(lote.conferir).toBe(true);
    expect(lote.conferirMotivo).toMatch(/teto/i);
  });
});
