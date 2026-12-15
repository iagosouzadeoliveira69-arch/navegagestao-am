/* Leitura do XML da NF-e (arquivo que o fornecedor/cliente já tem).
   Extrai emitente, destinatário, itens e os volumes do transporte (<vol>)
   para criar os lotes automaticamente, sem digitação e sem certificado.


   Peso por item (Lote C), nesta ordem de confiança:
   1. unidade de peso da nota (uCom KG/G/T): a quantidade JÁ é o peso —
      item "ARROZ 50KG" vendido em KG com qCom 5.000 pesa 5.000 kg,
      nunca 5.000 × 50;
   2. estimativa por unidade: catálogo de produtos (editável) ou o peso
      embutido no nome ("saca 50 kg" × quantidade contável);
   3. total do transporte: soma de pesoB/pesoL de TODOS os <vol> (antes só
      lia o primeiro). O total reconcilia as estimativas (rateio
      proporcional à estimativa, não ao valor vProd — produto caro e leve
      não "pesa" mais). Item sem estimativa recebe o restante do total e
      nasce marcado "conferir"; sem total e sem estimativa, peso 0 e
      "conferir" — nada de inventar 1 kg / 0,01 m³ em silêncio. */

import {
  avaliarQuantidadeLote, novoCodigoUnico, produtoPadraoParaItem,
  type Carga, type ProdutoPadrao,
} from './domain';

export type FontePeso = 'unidade' | 'catalogo' | 'nome' | 'volumes' | 'rateio' | 'desconhecido';

export interface ItemNFe {
  nome: string;
  quantidade: number;
  unidade: string;
  pesoKg: number; // até 3 casas: item leve não vira 0 nem 1 kg inventado
  pesoFonte: FontePeso;
  conferir: boolean;
  conferirMotivo?: string;
}

export interface VolumeNFe {
  quantidade: number; // qVol
  especie: string; // esp (ex.: "SACAS", "CAIXAS")
  pesoLiquidoKg: number; // pesoL
  pesoBrutoKg: number; // pesoB
}

export interface NotaFiscal {
  chave: string;
  numero: string;
  emitente: string;
  destinatario: string;
  municipioDestino: string;
  pesoBrutoKg: number; // soma do pesoB de todos os <vol>
  pesoLiquidoKg: number; // soma do pesoL de todos os <vol>
  quantidadeVolumes: number; // soma do qVol
  volumes: VolumeNFe[];
  itens: ItemNFe[];
}

function texto(el: Element | Document, tag: string): string {
  const n = el.getElementsByTagName(tag)[0];
  return n?.textContent?.trim() ?? '';
}

function numero(el: Element | Document, tag: string): number {
  const v = parseFloat(texto(el, tag).replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
}

const arred3 = (v: number) => Math.round(v * 1000) / 1000;

/** Fator para kg quando a unidade comercial já é peso; null se é contável. */
export function fatorPesoUnidade(unidade: string): number | null {
  const u = unidade.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (u === 'KG' || u === 'KGS' || u === 'QUILO' || u === 'QUILOS') return 1;
  if (u === 'G' || u === 'GR' || u === 'GRAMA' || u === 'GRAMAS') return 0.001;
  if (u === 'MG') return 0.000001;
  if (u === 'T' || u === 'TON' || u === 'TONELADA' || u === 'TONELADAS') return 1000;
  return null;
}

/** Peso embutido no nome, por unidade contável: "50KG", "0,5 kg" e também
    caixa fechada "12X1KG" (= 12 kg por caixa). Null se não houver. */
export function pesoEmbutidoNoNome(nome: string): number | null {
  const mult = nome.match(/(\d+)\s*[xX]\s*(\d+(?:[.,]\d+)?)\s*kg\b/i);
  if (mult) {
    const v = parseInt(mult[1], 10) * parseFloat(mult[2].replace(',', '.'));
    return v > 0 ? v : null;
  }
  const m = nome.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return v > 0 ? v : null;
}

/** Quantidade equivalente na unidade do catálogo: tijolo vendido em UN vira
    milheiro ÷1000; item vendido em KG vira unidades pelo peso do catálogo. */
export function quantidadeEquivalenteCatalogo(
  item: Pick<ItemNFe, 'quantidade' | 'unidade' | 'pesoKg'>,
  produto: ProdutoPadrao,
): number {
  if (fatorPesoUnidade(item.unidade) != null) {
    return produto.pesoKg > 0 ? item.pesoKg / produto.pesoKg : 0;
  }
  const u = item.unidade.trim().toUpperCase();
  if (/milheiro/i.test(produto.unidade) && (u === 'UN' || u === 'UND' || u === 'UNID' || u === 'PC' || u === 'PÇ')) {
    return item.quantidade / 1000;
  }
  return item.quantidade;
}

interface ItemBruto {
  nome: string;
  quantidade: number;
  unidade: string;
  valor: number;
}

export function lerXmlNFe(xml: string, catalogo?: ProdutoPadrao[]): NotaFiscal {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('Arquivo XML inválido. Confira se é o XML da NF-e.');
  }
  const inf = doc.getElementsByTagName('infNFe')[0];
  if (!inf) throw new Error('Não encontrei os dados da NF-e neste arquivo.');
  const chave = (inf.getAttribute('Id') ?? '').replace(/^NFe/, '');
  const emit = doc.getElementsByTagName('emit')[0];
  const dest = doc.getElementsByTagName('dest')[0];
  const transp = doc.getElementsByTagName('transp')[0];

  // TODOS os volumes do transporte, não só o primeiro <vol>
  const volumes: VolumeNFe[] = transp
    ? Array.from(transp.getElementsByTagName('vol')).map((vol) => ({
      quantidade: numero(vol, 'qVol'),
      especie: texto(vol, 'esp'),
      pesoLiquidoKg: numero(vol, 'pesoL'),
      pesoBrutoKg: numero(vol, 'pesoB'),
    }))
    : [];
  const pesoBruto = volumes.reduce((a, v) => a + v.pesoBrutoKg, 0);
  const pesoLiquido = volumes.reduce((a, v) => a + v.pesoLiquidoKg, 0);
  const quantidadeVolumes = volumes.reduce((a, v) => a + v.quantidade, 0);
  // total de referência: bruto; sem bruto, o líquido (melhor que nada)
  const pesoTotal = pesoBruto > 0 ? pesoBruto : pesoLiquido;

  const dets = Array.from(doc.getElementsByTagName('det'));
  const brutos: ItemBruto[] = dets.map((det) => {
    const prod = det.getElementsByTagName('prod')[0] ?? det;
    const qCom = numero(prod, 'qCom');
    return {
      nome: texto(prod, 'xProd'),
      quantidade: qCom > 0 ? qCom : numero(prod, 'qTrib'),
      unidade: texto(prod, 'uCom') || texto(prod, 'uTrib'),
      valor: numero(prod, 'vProd'),
    };
  }).filter((i) => i.nome && i.quantidade > 0);
  if (!brutos.length) throw new Error('A nota não tem itens legíveis.');

  // 1) peso exato pela unidade; 2) estimativa catálogo/nome; 3) desconhecido
  type Classificado = ItemBruto & {
    exatoKg: number | null;
    estimadoKg: number | null;
    fonteEstimativa: 'catalogo' | 'nome' | null;
  };
  const classificados: Classificado[] = brutos.map((i) => {
    const fator = fatorPesoUnidade(i.unidade);
    if (fator != null) {
      // vendido em KG/G/T: a quantidade já é o peso; o "50kg" do nome é o
      // tamanho da embalagem e NÃO multiplica nada
      return { ...i, exatoKg: i.quantidade * fator, estimadoKg: null, fonteEstimativa: null };
    }
    const padrao = produtoPadraoParaItem(i.nome, catalogo);
    if (padrao && padrao.pesoKg > 0) {
      const qtdEq = quantidadeEquivalenteCatalogo({ ...i, pesoKg: 0 }, padrao);
      return { ...i, exatoKg: null, estimadoKg: qtdEq * padrao.pesoKg, fonteEstimativa: 'catalogo' as const };
    }
    const embutido = pesoEmbutidoNoNome(i.nome);
    if (embutido != null) {
      return { ...i, exatoKg: null, estimadoKg: i.quantidade * embutido, fonteEstimativa: 'nome' as const };
    }
    return { ...i, exatoKg: null, estimadoKg: null, fonteEstimativa: null };
  });

  const somaExata = classificados.reduce((a, i) => a + (i.exatoKg ?? 0), 0);
  const estimados = classificados.filter((i) => i.estimadoKg != null);
  const somaEstimada = estimados.reduce((a, i) => a + (i.estimadoKg ?? 0), 0);
  const desconhecidos = classificados.filter((i) => i.exatoKg == null && i.estimadoKg == null);

  const itens: ItemNFe[] = classificados.map((i) => {
    const base = { nome: i.nome, quantidade: i.quantidade, unidade: i.unidade };
    if (i.exatoKg != null) {
      const inconsistente = pesoTotal > 0 && somaExata > pesoTotal * 1.02;
      return {
        ...base, pesoKg: arred3(i.exatoKg), pesoFonte: 'unidade' as const,
        conferir: inconsistente,
        conferirMotivo: inconsistente
          ? 'Itens vendidos em KG somam mais que o peso dos volumes da nota — conferir.'
          : undefined,
      };
    }
    if (i.estimadoKg != null) {
      if (pesoTotal > 0 && !desconhecidos.length) {
        // reconcilia as estimativas com o total medido dos volumes,
        // proporcional à estimativa de cada item (não ao valor)
        const resto = Math.max(pesoTotal - somaExata, 0);
        const peso = somaEstimada > 0 ? resto * ((i.estimadoKg ?? 0) / somaEstimada) : 0;
        const divergente = somaEstimada > 0 && Math.abs(resto - somaEstimada) / somaEstimada > 0.25;
        return {
          ...base, pesoKg: arred3(peso), pesoFonte: 'volumes' as const,
          conferir: divergente || peso <= 0,
          conferirMotivo: peso <= 0
            ? 'Peso dos volumes não cobre os itens em KG da nota — conferir na balança.'
            : divergente
              ? 'Peso dos volumes diverge bastante da estimativa do catálogo/nome — conferir na balança.'
              : undefined,
        };
      }
      // com item desconhecido na nota, a estimativa fica como está e o
      // restante do total vai para quem não tem estimativa (abaixo)
      return {
        ...base, pesoKg: arred3(i.estimadoKg), pesoFonte: i.fonteEstimativa as FontePeso,
        conferir: false,
      };
    }
    // desconhecido: recebe o restante do total dos volumes, rateado pela
    // quantidade entre os desconhecidos, sempre marcado para conferir
    if (pesoTotal > 0) {
      const resto = pesoTotal - somaExata - somaEstimada;
      const somaQtdDesc = desconhecidos.reduce((a, x) => a + x.quantidade, 0);
      const peso = resto > 0 && somaQtdDesc > 0 ? resto * (i.quantidade / somaQtdDesc) : 0;
      return {
        ...base, pesoKg: arred3(Math.max(peso, 0)), pesoFonte: 'rateio' as const,
        conferir: true,
        conferirMotivo: peso > 0
          ? 'Peso rateado do total dos volumes (item fora do catálogo e sem peso no nome) — conferir na balança.'
          : 'Peso dos volumes não sobrou para este item — conferir na balança.',
      };
    }
    return {
      ...base, pesoKg: 0, pesoFonte: 'desconhecido' as const,
      conferir: true,
      conferirMotivo: 'Nota sem peso nos volumes e item sem peso conhecido — pesar e corrigir antes de embarcar.',
    };
  });

  return {
    chave,
    numero: texto(doc, 'nNF'),
    emitente: emit ? texto(emit, 'xNome') : '',
    destinatario: dest ? texto(dest, 'xNome') : '',
    municipioDestino: dest ? texto(dest, 'xMun') : '',
    pesoBrutoKg: pesoBruto,
    pesoLiquidoKg: pesoLiquido,
    quantidadeVolumes,
    volumes,
    itens,
  };
}

/* Cubagem estimada por kg quando o produto não está no catálogo:
   referência conservadora para carga geral; conferir com trena/balança. */
export const M3_POR_KG_PADRAO = 0.0015;

/** Lotes (uma etiqueta por item) criados a partir da nota, já com a chave de
    44 dígitos gravada para bloquear importação duplicada do mesmo XML.
    Item leve mantém o peso/cubagem reais (0,4 kg / 0,004 m³); item sem peso
    ou cubagem nasce com 0 e marcado "conferir", nunca com 1 kg / 0,01 m³
    inventados. Quantidade absurda (teto do catálogo) também marca conferir. */
export function lotesDaNota(
  nota: NotaFiscal,
  destino: string,
  agoraMs = Date.now(),
  catalogo?: ProdutoPadrao[],
  limiteQuantidadeConfig?: number,
  existentes: Iterable<string> = [],
): Carga[] {
  const usados = new Set(existentes);
  const chave = nota.chave.replace(/\D/g, '');
  return nota.itens.map((i) => {
    const padrao = produtoPadraoParaItem(i.nome, catalogo);
    const peso = i.pesoKg > 0
      ? i.pesoKg
      : (padrao && fatorPesoUnidade(i.unidade) == null
        ? arred3(quantidadeEquivalenteCatalogo(i, padrao) * padrao.pesoKg)
        : 0);
    const m3 = padrao
      ? arred3(quantidadeEquivalenteCatalogo({ ...i, pesoKg: peso }, padrao) * padrao.m3)
      : arred3(peso * M3_POR_KG_PADRAO);
    const motivos: string[] = [];
    if (i.conferir && i.conferirMotivo) motivos.push(i.conferirMotivo);
    if (!(peso > 0)) motivos.push('Peso não informado na nota — pesar antes de embarcar.');
    if (!(m3 > 0)) motivos.push('Cubagem não estimada — medir antes de embarcar.');
    // teto é em unidades do catálogo: item vendido em KG compara pelos
    // fardos/sacas equivalentes, não pelos quilos (5.000 kg ≠ 5.000 sacas)
    const qtdParaTeto = padrao
      ? quantidadeEquivalenteCatalogo({ ...i, pesoKg: peso }, padrao)
      : (fatorPesoUnidade(i.unidade) != null ? 0 : i.quantidade);
    const absurda = avaliarQuantidadeLote({
      quantidade: qtdParaTeto, produto: padrao, limiteConfig: limiteQuantidadeConfig,
    });
    if (absurda.nivel !== 'ok') motivos.push(`Quantidade da nota acima do teto usual: ${absurda.motivos[0]}`);
    return {
      id: (() => { const id = novoCodigoUnico('NG', usados); usados.add(id); return id; })(),
      nome: i.nome,
      destino,
      recebedor: nota.destinatario || `Retirada no porto — ${destino}`,
      remetente: nota.emitente || undefined,
      peso,
      m3,
      tipo: padrao?.tipo ?? 'caixa',
      zona: null,
      status: 'porto' as const,
      quantidade: i.quantidade,
      unidade: i.unidade || undefined,
      conferir: motivos.length > 0 || undefined,
      conferirMotivo: motivos.length ? motivos.join(' ') : undefined,
      notaFiscal: nota.numero ? `NF ${nota.numero}` : (chave || undefined),
      chaveNFe: chave.length === 44 ? chave : undefined,
      criadoEm: agoraMs,
      atualizadoEm: agoraMs,
    };
  });
}
