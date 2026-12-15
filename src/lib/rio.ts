/* Nível do rio (cota do Rio Negro) — fontes, parser e cache.
   Pesquisa de 2026-12-14 (ver docs/LOTE-D-PRODUTO-COMERCIAL.md):
   - ANA/HidroWeb: a API exige credencial solicitada por e-mail
     (https://www.snirh.gov.br/hidroweb/acesso-api). Credencial não pode ir
     num app público sem servidor: automático confiável = credencial ANA +
     proxy (ex.: Supabase Edge Function guardando o segredo).
   - Porto de Manaus: publica a cota diária em tabela HTML, sem API
     (https://portodemanaus.com.br/nivel-do-rio-negro/). O navegador pode
     bloquear a leitura direta por CORS; por isso a fonte é configurável e
     aceita um proxy do dono que devolva o HTML ou JSON.
   - SGB (Serviço Geológico do Brasil): boletins, não API.
   A régua manual continua sendo o caminho principal e o fallback: nada aqui
   sobrescreve a medição do dia sem o usuário confirmar na tela Rio & Seca. */

export type FonteRio = 'manual' | 'porto-manaus' | 'proxy';

export interface ConfigRio {
  fonte: FonteRio;
  /** URL do proxy do dono (Edge Function etc.): devolve o HTML da página do
      Porto ou JSON { "regua": 19.35, "data": "2026-12-14" }. */
  urlProxy: string;
}

export const URL_PORTO_MANAUS = 'https://portodemanaus.com.br/nivel-do-rio-negro/';

export interface LeituraRio {
  regua: number; // cota em metros
  dataMedicao: string | null; // "2026-12-14" quando a fonte informa
  fonte: string; // nome exibido/citado na tela
  urlFonte: string;
  obtidoEm: number; // timestamp da busca (para o cache)
  doCache?: boolean;
}

/** Cota plausível do Rio Negro em Manaus fica entre ~10 m e ~31 m; fora de
    0–40 m é quase certamente outro número da página (ano, telefone...). */
const cotaPlausivel = (v: number) => Number.isFinite(v) && v > 5 && v < 40;

const numeroBR = (t: string) => Number(t.replace(/\./g, '').replace(',', '.'));

/**
 * Extrai a cota mais recente do HTML da página do Porto de Manaus.
 * A página publica uma tabela diária (data × cota); o parser procura linhas
 * com data dd/mm/aaaa seguida de um número plausível e fica com a primeira
 * (a tabela lista do dia mais recente para trás). Também aceita o formato
 * "cota ... 19,35 m" como reserva. Devolve null se não reconhecer nada —
 * a tela então mantém a régua manual, sem inventar número.
 */
export function parseCotaPortoManaus(html: string): { regua: number; dataMedicao: string | null } | null {
  const texto = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');

  const linha = /(\d{2})\/(\d{2})\/(\d{4})\D{0,40}?(\d{1,2}[.,]\d{1,2})\s*m?\b/g;
  for (let m = linha.exec(texto); m; m = linha.exec(texto)) {
    const regua = numeroBR(m[4]);
    if (cotaPlausivel(regua)) {
      return { regua, dataMedicao: `${m[3]}-${m[2]}-${m[1]}` };
    }
  }
  const solta = /(?:cota|n[ií]vel)[^0-9]{0,60}?(\d{1,2}[.,]\d{1,2})\s*m\b/i.exec(texto);
  if (solta) {
    const regua = numeroBR(solta[1]);
    if (cotaPlausivel(regua)) return { regua, dataMedicao: null };
  }
  return null;
}

/** Aceita a resposta do proxy: JSON {regua, data?} ou o HTML da página. */
export function parseRespostaRio(corpo: string): { regua: number; dataMedicao: string | null } | null {
  const t = corpo.trim();
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t) as { regua?: unknown; cota?: unknown; data?: unknown; dataMedicao?: unknown };
      const bruto = typeof j.regua === 'number' ? j.regua : typeof j.cota === 'number' ? j.cota : null;
      if (bruto != null && cotaPlausivel(bruto)) {
        const data = typeof j.dataMedicao === 'string' ? j.dataMedicao : typeof j.data === 'string' ? j.data : null;
        return { regua: bruto, dataMedicao: data };
      }
      return null;
    } catch { return null; }
  }
  return parseCotaPortoManaus(corpo);
}

/* ---------- Cache local (a cota é diária; não precisa buscar toda hora) ---------- */
const CHAVE_CACHE = 'navegagestao-rio-cache';
export const CACHE_RIO_MS = 6 * 60 * 60 * 1000; // 6 h

type Armazenamento = Pick<Storage, 'getItem' | 'setItem'>;
const armazenamentoPadrao = (): Armazenamento | null => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

export function lerCacheRio(agora = Date.now(), storage: Armazenamento | null = armazenamentoPadrao()): LeituraRio | null {
  try {
    const bruto = storage?.getItem(CHAVE_CACHE);
    if (!bruto) return null;
    const l = JSON.parse(bruto) as LeituraRio;
    if (!cotaPlausivel(l.regua) || agora - l.obtidoEm > CACHE_RIO_MS) return null;
    return { ...l, doCache: true };
  } catch { return null; }
}

export function gravarCacheRio(l: LeituraRio, storage: Armazenamento | null = armazenamentoPadrao()): void {
  try { storage?.setItem(CHAVE_CACHE, JSON.stringify(l)); } catch { /* sem espaço: segue sem cache */ }
}

/**
 * Busca a cota na fonte configurada. Lança Error amigável quando não dá
 * (sem internet, CORS, página mudou) — a tela mostra o erro e a régua manual
 * continua valendo. `fetchFn` é injetável para teste.
 */
export async function buscarCotaRio(
  cfg: ConfigRio,
  opcoes: { forcar?: boolean; fetchFn?: typeof fetch; agora?: number; storage?: Armazenamento | null } = {},
): Promise<LeituraRio> {
  if (cfg.fonte === 'manual') throw new Error('Fonte automática desligada nas Configurações. Registre a régua manualmente.');
  const agora = opcoes.agora ?? Date.now();
  if (!opcoes.forcar) {
    const cache = lerCacheRio(agora, opcoes.storage);
    if (cache) return cache;
  }
  const url = cfg.fonte === 'proxy' ? cfg.urlProxy.trim() : URL_PORTO_MANAUS;
  if (!url) throw new Error('Informe a URL do proxy nas Configurações (Rio).');
  const fonte = cfg.fonte === 'proxy' ? 'Proxy configurado (Porto de Manaus / ANA)' : 'Porto de Manaus — nível do Rio Negro';

  let corpo: string;
  try {
    const r = await (opcoes.fetchFn ?? fetch)(url, { headers: { Accept: 'text/html,application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    corpo = await r.text();
  } catch {
    throw new Error(cfg.fonte === 'porto-manaus'
      ? 'Não consegui ler a página do Porto de Manaus daqui (o site pode bloquear leitura direta/CORS). Configure um proxy nas Configurações ou registre a régua manualmente.'
      : 'Não consegui falar com o proxy configurado. Confira a URL nas Configurações ou registre a régua manualmente.');
  }
  const parsed = parseRespostaRio(corpo);
  if (!parsed) throw new Error('A fonte respondeu, mas não reconheci a cota no conteúdo. A página pode ter mudado — registre a régua manualmente e avise o suporte.');
  const leitura: LeituraRio = { ...parsed, fonte, urlFonte: url, obtidoEm: agora };
  gravarCacheRio(leitura, opcoes.storage);
  return leitura;
}
