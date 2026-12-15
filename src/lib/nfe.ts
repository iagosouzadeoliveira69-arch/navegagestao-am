/* Leitura do XML da NF-e (arquivo que o fornecedor/cliente já tem).
   Extrai emitente, destinatário, itens e peso do transporte para criar os
   lotes automaticamente, sem digitação e sem certificado digital. */

import { novoCodigoUnico, produtoPadraoParaItem, type Carga } from './domain';

export interface ItemNFe {
  nome: string;
  quantidade: number;
  unidade: string;
  pesoKg: number; // rateado pelo peso bruto do transporte quando disponível
}

export interface NotaFiscal {
  chave: string;
  numero: string;
  emitente: string;
  destinatario: string;
  municipioDestino: string;
  pesoBrutoKg: number;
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

export function lerXmlNFe(xml: string): NotaFiscal {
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
  const pesoBruto = transp ? numero(transp, 'pesoB') : 0;

  const dets = Array.from(doc.getElementsByTagName('det'));
  const brutos = dets.map((det) => {
    const prod = det.getElementsByTagName('prod')[0] ?? det;
    return {
      nome: texto(prod, 'xProd'),
      quantidade: numero(prod, 'qCom'),
      unidade: texto(prod, 'uCom'),
      valor: numero(prod, 'vProd'),
    };
  }).filter((i) => i.nome && i.quantidade > 0);
  if (!brutos.length) throw new Error('A nota não tem itens legíveis.');

  // Peso por item: rateio do peso bruto pelo valor; sem peso bruto, estima
  // pelo nome do produto (saca/fardo com kg no nome) ou deixa para conferir.
  const totalValor = brutos.reduce((a, i) => a + i.valor, 0);
  const itens: ItemNFe[] = brutos.map((i) => {
    let pesoKg = 0;
    if (pesoBruto > 0 && totalValor > 0) pesoKg = pesoBruto * (i.valor / totalValor);
    else {
      const m = i.nome.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
      if (m) pesoKg = i.quantidade * parseFloat(m[1].replace(',', '.'));
    }
    return { nome: i.nome, quantidade: i.quantidade, unidade: i.unidade, pesoKg: Math.round(pesoKg) };
  });

  return {
    chave,
    numero: texto(doc, 'nNF'),
    emitente: emit ? texto(emit, 'xNome') : '',
    destinatario: dest ? texto(dest, 'xNome') : '',
    municipioDestino: dest ? texto(dest, 'xMun') : '',
    pesoBrutoKg: pesoBruto,
    itens,
  };
}

/* Cubagem estimada por kg quando o produto não está no catálogo padrão:
   referência conservadora para carga geral; conferir com trena/balança. */
export const M3_POR_KG_PADRAO = 0.0015;

/** Lotes (uma etiqueta por item) criados a partir da nota, já com a chave de
    44 dígitos gravada para bloquear importação duplicada do mesmo XML. */
export function lotesDaNota(nota: NotaFiscal, destino: string, agoraMs = Date.now(), existentes: Iterable<string> = []): Carga[] {
  const usados = new Set(existentes);
  const chave = nota.chave.replace(/\D/g, '');
  return nota.itens.map((i) => {
    const padrao = produtoPadraoParaItem(i.nome);
    const peso = i.pesoKg > 0 ? i.pesoKg : Math.round(i.quantidade * (padrao?.pesoKg ?? 0));
    const m3 = padrao ? Math.round(i.quantidade * padrao.m3 * 100) / 100 : Math.round(peso * M3_POR_KG_PADRAO * 100) / 100;
    return {
      id: (() => { const id = novoCodigoUnico('NG', usados); usados.add(id); return id; })(),
      nome: i.nome,
      destino,
      recebedor: nota.destinatario || `Retirada no porto — ${destino}`,
      remetente: nota.emitente || undefined,
      peso: Math.max(peso, 1),
      m3: Math.max(m3, 0.01),
      tipo: padrao?.tipo ?? 'caixa',
      zona: null,
      status: 'porto' as const,
      quantidade: i.quantidade,
      notaFiscal: nota.numero ? `NF ${nota.numero}` : (chave || undefined),
      chaveNFe: chave.length === 44 ? chave : undefined,
      criadoEm: agoraMs,
      atualizadoEm: agoraMs,
    };
  });
}
