/* Regras de negócio do NavegaGestão AM — fonte única das regras.
   Tudo que é cálculo, permissão ou parâmetro mora aqui; as telas só exibem.
   Os parâmetros (rota, fretes, custos, capacidades, cenários) ficam em
   Estado.config e são editáveis pelo Dono na tela Configurações. */

export type Papel = 'dono' | 'comandante' | 'conferente' | 'bilheteiro';
export type Cenario = 'cheia' | 'vazante' | 'seca';
export type StatusVolume = 'porto' | 'embarcado' | 'entregue' | 'ocorrencia';
export type TipoCarga = 'frágil' | 'pesada' | 'fardo' | 'caixa';
export type Sentido = 'subindo' | 'descendo';
export type ModuloId =
  | 'painel' | 'recebimento' | 'estufagem' | 'volumes' | 'passagens'
  | 'combustivel' | 'seca' | 'dre' | 'historico' | 'rastreio' | 'config' | 'equipe';

export interface Canhoto {
  recebidoPor: string;
  documento?: string;
  quando: number;
  assinatura?: string; // imagem (data URL) pequena
  foto?: string; // imagem (data URL) comprimida
  registradoPor?: string;
  quantidade?: number; // entrega parcial de lote: unidades entregues neste canhoto
}

export interface Carga {
  id: string;
  nome: string;
  destino: string;
  peso: number; // kg
  m3: number;
  tipo: TipoCarga;
  zona: string | null;
  status: StatusVolume;
  recebedor?: string;
  remetente?: string;
  telefone?: string;
  ocorrencia?: string;
  statusAntes?: StatusVolume;
  canhoto?: Canhoto;
  removido?: boolean;
  quantidade?: number; // lote: nº de unidades (ex.: 400 sacas) — 1 etiqueta para o lote
  unidade?: string; // unidade da quantidade (sacas, kg, UN da NF-e...)
  lotePaiId?: string; // lote original, quando esta carga nasceu de uma divisão
  conferir?: boolean; // peso/cubagem estimados ou ausentes: conferir na balança/trena
  conferirMotivo?: string;
  notaFiscal?: string; // número exibido da NF do lote (ex.: "NF 123")
  chaveNFe?: string; // chave de acesso de 44 dígitos (trava contra importação duplicada)
  criadoEm?: number;
  atualizadoEm: number;
}

export type TipoPassagem = 'rede' | 'camarote';
export interface Passagem {
  id: string;
  nome: string;
  documento?: string;
  origem: string;
  destino: string;
  tipo: TipoPassagem;
  valor: number;
  status: 'vendida' | 'embarcado' | 'desembarcado' | 'cancelada';
  vendidoPor?: string;
  atualizadoEm: number;
}

export interface Destino {
  nome: string;
  cor: string;
  freteKg: number; // R$/kg
  freteM3: number; // R$/m³
  horas: number; // horas de navegação desde a origem (subindo)
  rede: number; // preço da passagem em rede
  camarote: number; // preço da passagem em camarote
}

export interface ParamCenario { nome: string; regua: number; limiteT: number; taxaSeca: number; transbordo: boolean }

export interface Config {
  atualizadoEm: number;
  empresa: string;
  embarcacao: string;
  origem: string;
  destinos: Destino[];
  capM3: number;
  capPassageiros: number;
  horasDescendoFator: number; // descida leva X do tempo da subida
  consumoBase: Record<Sentido, number>; // L/h a 1.200 RPM, vazia
  rpmMeta: number;
  custosFixos: { nome: string; valor: number }[];
  custoTransbordo: number;
  cenarios: Record<Cenario, ParamCenario>;
  limiarRegua: { cheia: number; seca: number }; // régua (m) que separa os cenários
  metas: { ocupacao: number; lh: number; lucro: number };
  produtos: ProdutoPadrao[]; // catálogo editável pelo dono (Configurações)
  limiteQuantidadeLote: number; // alerta de quantidade absurda no recebimento
}

export interface Combustivel {
  sentido: Sentido;
  rpm: number;
  diesel: number; // R$/L
  pesoSimT: number | null; // null = usar o peso real embarcado
  horimetroInicio: number | null;
  horimetroFim: number | null;
  litrosAbastecidos: number | null; // consumo real medido na viagem
}

export interface ResumoViagem {
  id: string;
  nome: string;
  saida: string | null;
  fechadaEm: number;
  cenario: Cenario;
  rota: string;
  receita: number;
  custos: number;
  lucro: number;
  margem: number;
  ocupacao: number;
  pesoT: number;
  volumes: number;
  entregues: number;
  ocorrencias: number;
  passageiros: number;
  litros: number;
  dieselReal: boolean;
}

export interface Estado {
  versao: 3;
  viagemId: string;
  viagemNome: string;
  saida: string | null; // data/hora de saída (ISO local, "2026-12-15T18:00")
  etapa: number;
  cenario: Cenario;
  reguaHoje: number | null; // medição real do dia (m)
  combustivel: Combustivel;
  cargas: Carga[];
  passagens: Passagem[];
  historico: ResumoViagem[];
  config: Config;
  atualizadoEm: number;
}

/* ---------- Constantes de tela ---------- */
export const ZONAS = [
  { id: 'popa-bb', nome: 'Fundo / Popa', lado: 'Bombordo', ordem: 0 },
  { id: 'popa-be', nome: 'Fundo / Popa', lado: 'Boreste', ordem: 0 },
  { id: 'meio-bb', nome: 'Meio', lado: 'Bombordo', ordem: 1 },
  { id: 'meio-be', nome: 'Meio', lado: 'Boreste', ordem: 1 },
  { id: 'proa-bb', nome: 'Boca / Proa', lado: 'Bombordo', ordem: 2 },
  { id: 'proa-be', nome: 'Boca / Proa', lado: 'Boreste', ordem: 2 },
];

export const ETAPAS = [
  { nome: 'Pré-Embarque', ico: '🧾', desc: 'Bilhetes, manifesto e recebimento' },
  { nome: 'Carregamento', ico: '🏗️', desc: 'Estufagem LIFO e conferência' },
  { nome: 'Trânsito', ico: '🌊', desc: 'Navegação e escalas' },
  { nome: 'Descarga', ico: '📦', desc: 'Entrega com canhoto' },
  { nome: 'Fechamento', ico: '💰', desc: 'Caixa e DRE da viagem' },
];

export const STATUS_LABEL: Record<StatusVolume, string> = {
  porto: '⏳ No Porto',
  embarcado: '🚢 Embarcado',
  entregue: '✅ Entregue c/ Canhoto',
  ocorrencia: '⚠️ Ocorrência',
};

export const CORES = ['#0e9f6e', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#0891b2', '#65a30d', '#9333ea'];

/* ---------- Papéis: quem usa, o que vê, o que altera ---------- */
export interface InfoPapel {
  nome: string;
  ico: string;
  modulos: ModuloId[];
  podeEditar: ModuloId[];
  ganhoCurto: string;
  ganhoLongo: string;
}
export const PAPEIS: Record<Papel, InfoPapel> = {
  dono: {
    nome: 'Dono / Gestor',
    ico: '👑',
    modulos: ['painel', 'recebimento', 'estufagem', 'volumes', 'passagens', 'combustivel', 'seca', 'dre', 'historico', 'rastreio', 'config', 'equipe'],
    podeEditar: ['painel', 'recebimento', 'estufagem', 'volumes', 'passagens', 'combustivel', 'seca', 'dre', 'historico', 'config', 'equipe'],
    ganhoCurto: 'Enxerga margem e ocupação antes de soltar as amarras, em vez de descobrir o prejuízo só no fim do mês.',
    ganhoLongo: 'Histórico por rota e estação para precificar frete, negociar diesel e sustentar crédito e investimento em frota.',
  },
  comandante: {
    nome: 'Comandante',
    ico: '🧭',
    modulos: ['painel', 'estufagem', 'volumes', 'passagens', 'combustivel', 'seca', 'historico', 'rastreio'],
    podeEditar: ['painel', 'combustivel', 'seca'],
    ganhoCurto: 'Calado, equilíbrio e cenário do rio na tela: decide carga e rotação com número, não com olhômetro.',
    ganhoLongo: 'Registro de viagens e consumo vira prova de boa gestão e base para manutenção preventiva do motor.',
  },
  conferente: {
    nome: 'Conferente / Gestor de Mercadorias',
    ico: '📦',
    modulos: ['painel', 'recebimento', 'estufagem', 'volumes', 'rastreio'],
    podeEditar: ['recebimento', 'estufagem', 'volumes'],
    ganhoCurto: 'Estufagem LIFO guiada e baixa com canhoto: fim do remanejamento de porão, do extravio sem registro e da discussão na entrega.',
    ganhoLongo: 'Produtividade medida por escala e histórico de ocorrências protegem o conferente e valorizam seu trabalho.',
  },
  bilheteiro: {
    nome: 'Bilheteiro / Agente',
    ico: '🎟️',
    modulos: ['painel', 'recebimento', 'volumes', 'passagens', 'rastreio'],
    podeEditar: ['recebimento', 'volumes', 'passagens'],
    ganhoCurto: 'Sabe as vagas por trecho e a previsão de chegada para vender sem superlotar e avisar quem espera no porto.',
    ganhoLongo: 'Vendas e encomendas registradas por agente viram comissão justa e carteira de clientes da linha.',
  },
};
export const podeVer = (p: Papel, m: ModuloId) => PAPEIS[p].modulos.includes(m);
export const podeEditar = (p: Papel, m: ModuloId) => PAPEIS[p].podeEditar.includes(m);
/** Resultado financeiro (lucro/margem/receita) só para quem pode ver o DRE. */
export const podeVerFinanceiro = (p: Papel) => podeVer(p, 'dre');

/* ---------- Identificadores ---------- */
const ALFA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem 0/O/1/I para não confundir
export function novoCodigo(prefixo = 'NG', tam = 6) {
  let s = '';
  const r = new Uint32Array(tam);
  crypto.getRandomValues(r);
  for (let i = 0; i < tam; i++) s += ALFA[r[i] % ALFA.length];
  return `${prefixo}-${s}`;
}

/* ---------- Configuração padrão e dados de exemplo ---------- */
export function configPadrao(): Config {
  return {
    atualizadoEm: 0,
    empresa: 'Minha Navegação',
    embarcacao: 'Embarcação principal',
    origem: 'Manaus',
    destinos: [
      { nome: 'Coari', cor: CORES[0], freteKg: 1.5, freteM3: 420, horas: 26, rede: 180, camarote: 450 },
      { nome: 'Tefé', cor: CORES[1], freteKg: 2.1, freteM3: 560, horas: 44, rede: 280, camarote: 700 },
      { nome: 'Tabatinga', cor: CORES[2], freteKg: 3.4, freteM3: 860, horas: 68, rede: 450, camarote: 1100 },
    ],
    capM3: 180,
    capPassageiros: 120,
    horasDescendoFator: 0.65,
    consumoBase: { subindo: 78, descendo: 55 },
    rpmMeta: 1200,
    custosFixos: [
      { nome: '🏗️ Estiva e carregadores', valor: 4200 },
      { nome: '🍲 Rancho e alimentação da tripulação', valor: 3600 },
      { nome: '🧾 Taxas portuárias e despacho', valor: 1850 },
      { nome: '🔧 Manutenção (rateio por viagem)', valor: 2900 },
      { nome: '👨‍✈️ Tripulação (diárias da viagem)', valor: 9800 },
    ],
    custoTransbordo: 6500,
    cenarios: {
      cheia: { nome: 'Cheia Normal', regua: 27.4, limiteT: 60, taxaSeca: 0, transbordo: false },
      vazante: { nome: 'Vazante Moderada', regua: 21.8, limiteT: 48, taxaSeca: 0.08, transbordo: false },
      seca: { nome: 'Seca Crítica', regua: 15.9, limiteT: 36, taxaSeca: 0.18, transbordo: true },
    },
    limiarRegua: { cheia: 24, seca: 18 },
    metas: { ocupacao: 85, lh: 95, lucro: 18500 },
    produtos: PRODUTOS_PADRAO.map((x) => ({ ...x, palavrasChave: [...x.palavrasChave] })),
    limiteQuantidadeLote: LIMITE_QUANTIDADE_LOTE_PADRAO,
  };
}

function hojeSaida() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T18:00`;
}

export function estadoVazio(config: Config = configPadrao()): Estado {
  return {
    versao: 3,
    viagemId: novoCodigo('VG', 5),
    viagemNome: 'Viagem 1',
    saida: hojeSaida(),
    etapa: 0,
    cenario: 'cheia',
    reguaHoje: null,
    combustivel: { sentido: 'subindo', rpm: 1400, diesel: 6.8, pesoSimT: null, horimetroInicio: null, horimetroFim: null, litrosAbastecidos: null },
    cargas: [],
    passagens: [],
    historico: [],
    config,
    atualizadoEm: 0,
  };
}

export function seed(): Estado {
  const t = 1;
  const c = (id: string, recebedor: string, nome: string, destino: string, peso: number, m3: number, tipo: TipoCarga, zona: string | null): Carga =>
    ({ id, recebedor, nome, destino, peso, m3, tipo, zona, status: zona ? 'embarcado' : 'porto', atualizadoEm: t, criadoEm: t });
  const s = estadoVazio();
  s.viagemId = 'VG-DEMO1';
  s.viagemNome = 'Viagem de demonstração';
  s.etapa = 1;
  s.cargas = [
    c('NG-1001', 'Mercadinho Central — Tabatinga', 'Fardos de arroz 50kg', 'Tabatinga', 9000, 16, 'fardo', 'popa-bb'),
    c('NG-1002', 'Distribuidora Alto Solimões', 'Caixas de óleo de soja', 'Tabatinga', 6500, 14, 'caixa', 'popa-be'),
    c('NG-1003', 'Constrular Tefé', 'Material de construção', 'Tefé', 8000, 12, 'pesada', 'meio-bb'),
    c('NG-1004', 'Eletro Lar Tefé', 'Eletrodomésticos (frágil)', 'Tefé', 2400, 18, 'frágil', 'meio-be'),
    c('NG-1005', 'Bar do Porto — Coari', 'Bebidas engradadas', 'Coari', 5200, 15, 'caixa', 'proa-be'),
    c('NG-1006', 'Retirada no porto — Coari', 'Encomendas e-commerce', 'Coari', 900, 9, 'caixa', null),
    c('NG-1007', 'Padaria Trigo Real — Tefé', 'Fardos de açúcar', 'Tefé', 7000, 13, 'fardo', null),
    c('NG-1008', 'Oficina Naval Tabatinga', 'Peças e motores (pesada)', 'Tabatinga', 4800, 8, 'pesada', null),
    c('NG-1009', 'Farmácia Saúde — Coari', 'Medicamentos (frágil)', 'Coari', 350, 3, 'frágil', null),
    c('NG-1010', 'Móveis Planejados BC', 'Móveis desmontados', 'Tabatinga', 3100, 22, 'caixa', null),
  ];
  // 70 passagens de exemplo, distribuídas por destino e tipo
  const plano: [string, TipoPassagem, number][] = [
    ['Coari', 'rede', 22], ['Coari', 'camarote', 3], ['Tefé', 'rede', 18], ['Tefé', 'camarote', 4],
    ['Tabatinga', 'rede', 19], ['Tabatinga', 'camarote', 4],
  ];
  let n = 1;
  for (const [dest, tipo, qtd] of plano) {
    const d = s.config.destinos.find((x) => x.nome === dest)!;
    for (let i = 0; i < qtd; i++) {
      s.passagens.push({
        id: `PS-${String(n).padStart(4, '0')}`, nome: `Passageiro ${String(n).padStart(2, '0')}`,
        origem: s.config.origem, destino: dest, tipo, valor: tipo === 'rede' ? d.rede : d.camarote,
        status: 'vendida', atualizadoEm: t,
      });
      n++;
    }
  }
  s.historico = [
    { id: 'VG-HIST1', nome: 'Viagem de outubro (exemplo)', saida: null, fechadaEm: t, cenario: 'vazante', rota: 'Manaus → Coari → Tefé → Tabatinga', receita: 98500, custos: 71200, lucro: 27300, margem: 27.7, ocupacao: 82, pesoT: 44, volumes: 31, entregues: 30, ocorrencias: 1, passageiros: 64, litros: 9100, dieselReal: true },
    { id: 'VG-HIST2', nome: 'Viagem de novembro (exemplo)', saida: null, fechadaEm: t, cenario: 'seca', rota: 'Manaus → Coari → Tefé → Tabatinga', receita: 81200, custos: 76900, lucro: 4300, margem: 5.3, ocupacao: 64, pesoT: 34, volumes: 26, entregues: 24, ocorrencias: 2, passageiros: 51, litros: 9800, dieselReal: true },
  ];
  s.atualizadoEm = t;
  return s;
}

/* ---------- Migração de dados antigos (v2 → v3) ---------- */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function migrar(raw: any): Estado {
  if (!raw || typeof raw !== 'object') return seed();
  if (raw.versao === 3) {
    const cfgBruta = raw.config ? { ...configPadrao(), ...raw.config } : configPadrao();
    // catálogo antigo/ausente ou inválido volta ao padrão; válido é mantido
    cfgBruta.produtos = catalogoValido(cfgBruta.produtos) ?? configPadrao().produtos;
    if (!(cfgBruta.limiteQuantidadeLote > 0)) cfgBruta.limiteQuantidadeLote = LIMITE_QUANTIDADE_LOTE_PADRAO;
    const base = estadoVazio(cfgBruta);
    // config mesclada (cfgBruta) vence: raw.config antigo pode não ter campos novos
    return { ...base, ...raw, config: cfgBruta, combustivel: { ...base.combustivel, ...(raw.combustivel ?? {}) } };
  }
  // versão 2 (protótipo): config fixa, sem passagens
  const s = seed();
  s.passagens = [];
  s.historico = [];
  s.etapa = raw.etapa ?? s.etapa;
  s.cenario = raw.cenario ?? s.cenario;
  if (raw.combustivel) {
    s.combustivel.sentido = raw.combustivel.sentido ?? 'subindo';
    s.combustivel.rpm = raw.combustivel.rpm ?? 1400;
    s.combustivel.diesel = raw.combustivel.diesel ?? 6.8;
  }
  if (Array.isArray(raw.cargas)) {
    s.cargas = raw.cargas.map((c: Carga) => ({
      ...c,
      zona: c.status === 'entregue' ? null : c.zona,
      atualizadoEm: 1,
    }));
  }
  return s;
}

/* ---------- Consultas básicas ---------- */
export const cargasAtivas = (s: Estado) => s.cargas.filter((c) => !c.removido);
export const embarcadas = (s: Estado) => cargasAtivas(s).filter((c) => c.zona);
export const pesoTotalKg = (s: Estado) => embarcadas(s).reduce((a, c) => a + c.peso, 0);
export const cubagemTotal = (s: Estado) => embarcadas(s).reduce((a, c) => a + c.m3, 0);
export const cenarioAtual = (s: Estado) => s.config.cenarios[s.cenario];
export const limiteKg = (s: Estado) => cenarioAtual(s).limiteT * 1000;
export const capZonaM3 = (s: Estado) => s.config.capM3 / ZONAS.length;
export const nomesDestinos = (s: Estado) => s.config.destinos.map((d) => d.nome);
export const destino = (s: Estado, nome: string) => s.config.destinos.find((d) => d.nome === nome);
export const corDestino = (s: Estado, nome: string) => destino(s, nome)?.cor ?? '#64748b';
export const ordemDestino = (s: Estado, nome: string) => {
  const i = nomesDestinos(s).indexOf(nome);
  return i < 0 ? 999 : i;
};
export const rotaTexto = (s: Estado) => [s.config.origem, ...nomesDestinos(s)].join(' → ');

export function valorFreteCarga(s: Estado, c: Pick<Carga, 'peso' | 'm3' | 'destino'>) {
  const d = destino(s, c.destino);
  if (!d) return 0;
  return Math.max(c.peso * d.freteKg, c.m3 * d.freteM3);
}
/** Frete realizado: tudo que já embarcou (inclui entregues e ocorrências). */
export const cargasFaturaveis = (s: Estado) => cargasAtivas(s).filter((c) => c.status !== 'porto');
export const freteBase = (s: Estado) => cargasFaturaveis(s).reduce((a, c) => a + valorFreteCarga(s, c), 0);

/* ---------- Combustível ---------- */
export function consumoLh(cfg: Config, sentido: Sentido, pesoT: number, rpm: number) {
  return cfg.consumoBase[sentido] * (1 + pesoT * 0.004) * Math.pow(rpm / 1200, 3);
}
export const horasViagem = (s: Estado, sentido: Sentido = s.combustivel.sentido) => {
  const max = Math.max(0, ...s.config.destinos.map((d) => d.horas));
  return sentido === 'subindo' ? max : max * s.config.horasDescendoFator;
};
/** Peso usado no cálculo de diesel do DRE: sempre o peso real embarcado. */
export const pesoRealT = (s: Estado) => pesoTotalKg(s) / 1000;
export const pesoSimuladoT = (s: Estado) => s.combustivel.pesoSimT ?? pesoRealT(s);

export function consumoReal(s: Estado) {
  const f = s.combustivel;
  const horas = f.horimetroInicio != null && f.horimetroFim != null && f.horimetroFim > f.horimetroInicio
    ? f.horimetroFim - f.horimetroInicio : null;
  const litros = f.litrosAbastecidos && f.litrosAbastecidos > 0 ? f.litrosAbastecidos : null;
  return { horas, litros, lh: horas && litros ? litros / horas : null };
}

export function dieselViagem(s: Estado) {
  const real = consumoReal(s);
  if (real.litros) return { litros: real.litros, custo: real.litros * s.combustivel.diesel, real: true };
  const lh = consumoLh(s.config, s.combustivel.sentido, pesoRealT(s), s.combustivel.rpm);
  const litros = lh * horasViagem(s);
  return { litros, custo: litros * s.combustivel.diesel, real: false };
}

/* ---------- Estufagem ---------- */
export function violacoesLIFO(s: Estado) {
  const out: { a: Carga; b: Carga }[] = [];
  const emb = embarcadas(s);
  for (const a of emb) {
    const za = ZONAS.find((z) => z.id === a.zona);
    if (!za) continue;
    for (const b of emb) {
      if (a.id === b.id) continue;
      const zb = ZONAS.find((z) => z.id === b.zona);
      if (!zb) continue;
      // a desce antes de b, mas está mais para o fundo que b
      if (ordemDestino(s, a.destino) < ordemDestino(s, b.destino) && za.ordem < zb.ordem) out.push({ a, b });
    }
  }
  const seen = new Set<string>();
  return out.filter((v) => {
    const k = `${v.a.destino}>${v.b.destino}@${v.a.zona}/${v.b.zona}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function equilibrio(s: Estado) {
  const emb = embarcadas(s);
  const bb = emb.filter((c) => c.zona!.endsWith('-bb')).reduce((a, c) => a + c.peso, 0);
  const be = emb.filter((c) => c.zona!.endsWith('-be')).reduce((a, c) => a + c.peso, 0);
  const tot = Math.max(bb + be, 1);
  return { bb, be, tot, dif: (Math.abs(bb - be) / tot) * 100 };
}
export const LIMITE_DESEQUILIBRIO = 10; // %

/** Zona sugerida pela regra LIFO: primeira parada na proa, última na popa.
    Só sugere zona com espaço livre, prefere o lado mais leve da embarcação
    (equilíbrio) e nunca uma posição que crie violação LIFO.
    Devolve null quando não há lugar adequado: a carga fica no porto. */
export function sugerirZona(s: Estado, c: Pick<Carga, 'destino' | 'm3'> & { id?: string; peso?: number }): string | null {
  const n = Math.max(nomesDestinos(s).length, 1);
  const i = ordemDestino(s, c.destino);
  const alvo = n === 1 ? 1 : Math.round(2 - (Math.min(i, n - 1) / (n - 1)) * 2);
  const emb = embarcadas(s).filter((x) => x.id !== c.id);
  const livre = (zid: string) => capZonaM3(s) - emb.filter((x) => x.zona === zid).reduce((a, x) => a + x.m3, 0);
  const lado = (suf: string) => emb.filter((x) => x.zona!.endsWith(suf)).reduce((a, x) => a + x.peso, 0);
  const ladosOrdem = lado('-bb') <= lado('-be') ? ['-bb', '-be'] : ['-be', '-bb'];
  const semViolacao = (zid: string) => {
    const z = ZONAS.find((x) => x.id === zid)!;
    return !emb.some((o) => {
      const zo = ZONAS.find((x) => x.id === o.zona);
      if (!zo) return false;
      const oi = ordemDestino(s, o.destino);
      return (i < oi && z.ordem < zo.ordem) || (oi < i && zo.ordem < z.ordem);
    });
  };
  const ordens = [alvo, alvo - 1, alvo + 1, alvo - 2, alvo + 2].filter((o) => o >= 0 && o <= 2);
  for (const o of ordens) {
    for (const suf of ladosOrdem) {
      const zid = ZONAS.find((z) => z.ordem === o && z.id.endsWith(suf))!.id;
      if (livre(zid) >= c.m3 && (o === alvo || semViolacao(zid))) return zid;
    }
  }
  return null;
}

export function avaliarEstufagem(s: Estado) {
  const viol = violacoesLIFO(s);
  const pesoT = pesoTotalKg(s) / 1000;
  const limT = limiteKg(s) / 1000;
  const occ = (cubagemTotal(s) / s.config.capM3) * 100;
  const eq = equilibrio(s);
  const zonasCheias = ZONAS.filter((z) => embarcadas(s).filter((c) => c.zona === z.id).reduce((a, c) => a + c.m3, 0) > capZonaM3(s));
  const aprovada = embarcadas(s).length > 0 && !viol.length && pesoT <= limT && occ <= 100 && eq.dif <= LIMITE_DESEQUILIBRIO && !zonasCheias.length;
  return { viol, pesoT, limT, occ, eq, zonasCheias, aprovada };
}

/* ---------- Passagens e lotação por trecho ---------- */
export const paradas = (s: Estado) => [s.config.origem, ...nomesDestinos(s)];
export const passagensAtivas = (s: Estado) => s.passagens.filter((p) => p.status !== 'cancelada');
/** Ocupação de cada trecho (perna entre duas paradas consecutivas). */
export function lotacaoTrechos(s: Estado) {
  const ps = paradas(s);
  return ps.slice(0, -1).map((de, i) => {
    const qtd = passagensAtivas(s).filter((p) => {
      const o = ps.indexOf(p.origem);
      const d = ps.indexOf(p.destino);
      return o <= i && d > i;
    }).length;
    return { de, para: ps[i + 1], qtd, cap: s.config.capPassageiros, livres: Math.max(s.config.capPassageiros - qtd, 0) };
  });
}
export function vagasEntre(s: Estado, origem: string, dest: string) {
  const ps = paradas(s);
  const o = ps.indexOf(origem);
  const d = ps.indexOf(dest);
  if (o < 0 || d <= o) return 0;
  return Math.min(...lotacaoTrechos(s).slice(o, d).map((t) => t.livres));
}
export function precoPassagem(s: Estado, origem: string, dest: string, tipo: TipoPassagem) {
  // preço proporcional ao trecho: diferença entre as tarifas a partir da origem
  const dd = destino(s, dest);
  if (!dd) return 0;
  const od = destino(s, origem);
  const total = tipo === 'rede' ? dd.rede : dd.camarote;
  const desconto = od ? (tipo === 'rede' ? od.rede : od.camarote) : 0;
  return Math.max(total - desconto, 0);
}
export const receitaPassagens = (s: Estado) => passagensAtivas(s).reduce((a, p) => a + p.valor, 0);

/* ---------- Previsão de chegada ---------- */
export function previsoes(s: Estado) {
  if (!s.saida) return [];
  const t0 = new Date(s.saida).getTime();
  if (Number.isNaN(t0)) return [];
  return s.config.destinos.map((d) => ({ destino: d.nome, horas: d.horas, chegada: new Date(t0 + d.horas * 3600_000) }));
}

/* ---------- Cenário do rio ---------- */
export function cenarioPelaRegua(cfg: Config, regua: number): Cenario {
  if (regua >= cfg.limiarRegua.cheia) return 'cheia';
  if (regua >= cfg.limiarRegua.seca) return 'vazante';
  return 'seca';
}

/* ---------- DRE ---------- */
export function calcDRE(s: Estado) {
  const cen = cenarioAtual(s);
  const fretes = freteBase(s);
  const taxaSeca = fretes * cen.taxaSeca;
  const passagens = receitaPassagens(s);
  const receita = fretes + taxaSeca + passagens;
  const diesel = dieselViagem(s);
  const custos: [string, number][] = [
    [diesel.real ? '⛽ Diesel (abastecimento real)' : '⛽ Diesel (estimado pelo peso real)', diesel.custo],
    ...s.config.custosFixos.map((c) => [c.nome, c.valor] as [string, number]),
  ];
  if (cen.transbordo) custos.push(['🚤 Transbordo na seca (baldeio)', s.config.custoTransbordo]);
  const totalCustos = custos.reduce((a, c) => a + c[1], 0);
  const lucro = receita - totalCustos;
  return {
    receitas: [['📦 Fretes de carga', fretes], ...(taxaSeca ? [['🏜️ Taxa de seca', taxaSeca] as [string, number]] : []), ['🎟️ Passagens', passagens]] as [string, number][],
    custos,
    receita,
    totalCustos,
    lucro,
    margem: receita ? (lucro / receita) * 100 : 0,
    diesel,
  };
}

/* ---------- Fechamento de viagem ---------- */
export function resumir(s: Estado): ResumoViagem {
  const dre = calcDRE(s);
  const ativos = cargasAtivas(s);
  return {
    id: s.viagemId,
    nome: s.viagemNome,
    saida: s.saida,
    fechadaEm: Date.now(),
    cenario: s.cenario,
    rota: rotaTexto(s),
    receita: dre.receita,
    custos: dre.totalCustos,
    lucro: dre.lucro,
    margem: dre.margem,
    ocupacao: (cargasFaturaveis(s).reduce((a, c) => a + c.m3, 0) / s.config.capM3) * 100,
    pesoT: cargasFaturaveis(s).reduce((a, c) => a + c.peso, 0) / 1000,
    volumes: cargasFaturaveis(s).length,
    entregues: ativos.filter((c) => c.status === 'entregue').length,
    ocorrencias: ativos.filter((c) => c.status === 'ocorrencia').length,
    passageiros: passagensAtivas(s).length,
    litros: dre.diesel.litros,
    dieselReal: dre.diesel.real,
  };
}

/** Fecha a viagem: guarda o resumo no histórico e abre a próxima.
    Cargas que ficaram no porto passam para a viagem seguinte. */
export function fecharViagem(s: Estado, agora = Date.now()): Estado {
  const resumo = { ...resumir(s), fechadaEm: agora };
  const num = s.historico.length + 2;
  return {
    ...s,
    viagemId: novoCodigo('VG', 5),
    viagemNome: `Viagem ${num}`,
    etapa: 0,
    saida: null,
    reguaHoje: s.reguaHoje,
    combustivel: { ...s.combustivel, pesoSimT: null, horimetroInicio: s.combustivel.horimetroFim, horimetroFim: null, litrosAbastecidos: null },
    cargas: s.cargas.filter((c) => !c.removido && c.status === 'porto').map((c) => ({ ...c, zona: null, atualizadoEm: agora })),
    passagens: [],
    historico: [resumo, ...s.historico.filter((h) => h.id !== resumo.id)],
    atualizadoEm: agora,
  };
}

/* ---------- Sincronização: junta duas cópias do mesmo estado ----------
   Cada volume e passagem tem seu próprio carimbo de tempo; a versão mais
   nova de cada item vence. Assim o conferente bipando e o bilheteiro
   vendendo ao mesmo tempo não apagam o trabalho um do outro. */
function mesclarLista<T extends { id: string; atualizadoEm: number }>(a: T[], b: T[]): T[] {
  const m = new Map<string, T>();
  for (const x of a) m.set(x.id, x);
  for (const y of b) {
    const x = m.get(y.id);
    if (!x || y.atualizadoEm > x.atualizadoEm) m.set(y.id, y);
  }
  // mantém a ordem de chegada: itens de a primeiro, depois os novos de b
  const ordem = [...a.map((x) => x.id), ...b.map((y) => y.id).filter((id) => !a.some((x) => x.id === id))];
  return ordem.map((id) => m.get(id)!);
}

export function mesclar(local: Estado, remoto: Estado): Estado {
  if (local.viagemId !== remoto.viagemId) {
    // uma das cópias fechou a viagem: vence quem já tem a outra no histórico
    if (remoto.historico.some((h) => h.id === local.viagemId)) return mesclarHistorico(remoto, local);
    if (local.historico.some((h) => h.id === remoto.viagemId)) return mesclarHistorico(local, remoto);
    return remoto.atualizadoEm >= local.atualizadoEm ? remoto : local;
  }
  const base = remoto.atualizadoEm >= local.atualizadoEm ? remoto : local;
  const config = (remoto.config.atualizadoEm ?? 0) >= (local.config.atualizadoEm ?? 0) ? remoto.config : local.config;
  return {
    ...base,
    config,
    cargas: mesclarLista(local.cargas, remoto.cargas),
    passagens: mesclarLista(local.passagens, remoto.passagens),
    historico: mesclarHist(local.historico, remoto.historico),
    atualizadoEm: Math.max(local.atualizadoEm, remoto.atualizadoEm),
  };
}
function mesclarHist(a: ResumoViagem[], b: ResumoViagem[]) {
  const m = new Map<string, ResumoViagem>();
  for (const h of [...a, ...b]) m.set(h.id, h);
  return [...m.values()].sort((x, y) => y.fechadaEm - x.fechadaEm);
}
function mesclarHistorico(vencedor: Estado, outro: Estado): Estado {
  return { ...vencedor, historico: mesclarHist(vencedor.historico, outro.historico) };
}

/* ---------- Formatação ---------- */
export const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const fmtNum = (v: number, d = 0) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtDataHora = (d: Date | number) =>
  new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/* Catálogo de produtos padrão para recebimento em lote (material de construção
   e afins): peso e cubagem típicos por unidade. No lote, informa-se só a
   quantidade e o sistema calcula peso, cubagem e frete — sem bipar unidade
   por unidade. Valores de referência, ajustáveis na prática de cada rota. */
export interface ProdutoPadrao {
  id: string; nome: string; unidade: string; pesoKg: number; m3: number;
  tipo: TipoCarga; palavrasChave: string[];
  tetoQuantidade?: number; // acima disto o recebimento pede confirmação (erro de digitação?)
}
export const PRODUTOS_PADRAO: ProdutoPadrao[] = [
  { id: 'cimento50', tetoQuantidade: 1200, nome: 'Saca de cimento 50 kg', unidade: 'sacas', pesoKg: 50, m3: 0.035, tipo: 'pesada', palavrasChave: ['cimento'] },
  { id: 'cimento25', tetoQuantidade: 2400, nome: 'Saca de cimento 25 kg', unidade: 'sacas', pesoKg: 25, m3: 0.018, tipo: 'pesada', palavrasChave: ['cimento'] },
  { id: 'tijolo', tetoQuantidade: 40, nome: 'Tijolo cerâmico (milheiro)', unidade: 'milheiros', pesoKg: 1800, m3: 1.1, tipo: 'pesada', palavrasChave: ['tijolo', 'ceramico', 'bloco ceramico'] },
  { id: 'telha', tetoQuantidade: 2000, nome: 'Telha de fibrocimento', unidade: 'telhas', pesoKg: 18, m3: 0.06, tipo: 'frágil', palavrasChave: ['telha', 'fibrocimento'] },
  { id: 'madeira', tetoQuantidade: 180, nome: 'Madeira serrada (m³)', unidade: 'm³', pesoKg: 700, m3: 1, tipo: 'pesada', palavrasChave: ['madeira', 'serrada', 'tabua', 'caibro'] },
  { id: 'arroz50', tetoQuantidade: 1200, nome: 'Fardo de arroz 50 kg', unidade: 'fardos', pesoKg: 50, m3: 0.07, tipo: 'fardo', palavrasChave: ['arroz'] },
  { id: 'acucar50', tetoQuantidade: 1200, nome: 'Saca de açúcar 50 kg', unidade: 'sacas', pesoKg: 50, m3: 0.06, tipo: 'fardo', palavrasChave: ['acucar'] },
  { id: 'gas13', tetoQuantidade: 1500, nome: 'Botijão de gás 13 kg', unidade: 'botijões', pesoKg: 28, m3: 0.09, tipo: 'pesada', palavrasChave: ['botijao', 'glp', 'gas de cozinha'] },
  { id: 'outro', nome: 'Outro produto (peso/cubagem por unidade)', unidade: 'unidades', pesoKg: 0, m3: 0, tipo: 'caixa', palavrasChave: [] },
];

/** Minúsculas, sem acentos e com espaços simples — para casar nomes da NF-e
    e municípios com o catálogo e com a rota. */
export function normalizarTexto(t: string): string {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function contemPalavra(textoNorm: string, palavraNorm: string): boolean {
  return new RegExp(`(^| )${palavraNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(textoNorm);
}

/** Produto padrão de um item da NF-e, pelas palavras-chave do catálogo.
    (Antes casava pela segunda palavra do nome — "de" em "Saca de cimento" —
    e quase todo item virava cimento.) O peso no nome ("25 kg") desempata
    produtos da mesma família; sem peso no nome, vale o primeiro do catálogo. */
export function produtoPadraoParaItem(nomeItem: string, catalogo: ProdutoPadrao[] = PRODUTOS_PADRAO): ProdutoPadrao | null {
  const nome = normalizarTexto(nomeItem);
  if (!nome) return null;
  const pesoNoNome = nome.match(/(\d+(?:[.,]\d+)?) ?kg\b/);
  const kg = pesoNoNome ? parseFloat(pesoNoNome[1].replace(',', '.')) : null;
  let melhor: ProdutoPadrao | null = null;
  let melhorPontos = 0;
  for (const prod of catalogo) {
    if (prod.id === 'outro') continue;
    let pontos = 0;
    for (const chave of prod.palavrasChave) {
      const c = normalizarTexto(chave);
      if (c && contemPalavra(nome, c)) pontos += c.length;
    }
    if (!pontos) continue;
    if (kg != null && prod.pesoKg === kg) pontos += 100;
    if (pontos > melhorPontos) { melhor = prod; melhorPontos = pontos; }
  }
  return melhor;
}

/** Destino da rota que corresponde ao município da NF-e (sem acento/caixa).
    Devolve null quando o município não é uma parada da rota. */
export function destinoDaNota(municipio: string, destinos: string[]): string | null {
  const m = normalizarTexto(municipio);
  if (!m) return null;
  return destinos.find((d) => normalizarTexto(d) === m)
    ?? destinos.find((d) => contemPalavra(m, normalizarTexto(d)) || contemPalavra(normalizarTexto(d), m))
    ?? null;
}

/** A nota (pela chave de 44 dígitos) já entrou nesta viagem? */
export function notaJaImportada(cargas: Pick<Carga, 'chaveNFe' | 'notaFiscal' | 'removido'>[], chave: string): boolean {
  const c = chave.replace(/\D/g, '');
  if (c.length !== 44) return false;
  return cargas.some((x) => !x.removido && (x.chaveNFe === c || x.notaFiscal?.replace(/\D/g, '') === c));
}

/* ---------- Catálogo editável, teto de quantidade e lote divisível (Lote C) ---------- */

/** Alerta padrão de quantidade absurda quando o produto não tem teto próprio. */
export const LIMITE_QUANTIDADE_LOTE_PADRAO = 1000;
/** Acima de (teto × este fator) o recebimento é bloqueado, não só alertado. */
export const FATOR_TETO_DURO = 2;

const TIPOS_CARGA: TipoCarga[] = ['frágil', 'pesada', 'fardo', 'caixa'];

/** Catálogo vindo da config/backup só vale se for uma lista sã de produtos;
    senão devolve null e quem chama usa o padrão. Nunca deixa a tela sem
    o item "outro" (peso/cubagem por unidade informados à mão). */
export function catalogoValido(raw: unknown): ProdutoPadrao[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out: ProdutoPadrao[] = [];
  const ids = new Set<string>();
  for (const r of raw as Partial<ProdutoPadrao>[]) {
    if (!r || typeof r !== 'object') return null;
    const id = String(r.id ?? '').trim();
    const nome = String(r.nome ?? '').trim();
    if (!id || !nome || ids.has(id)) return null;
    if (!Number.isFinite(r.pesoKg) || (r.pesoKg ?? -1) < 0) return null;
    if (!Number.isFinite(r.m3) || (r.m3 ?? -1) < 0) return null;
    ids.add(id);
    out.push({
      id, nome,
      unidade: String(r.unidade ?? 'unidades').trim() || 'unidades',
      pesoKg: r.pesoKg as number,
      m3: r.m3 as number,
      tipo: TIPOS_CARGA.includes(r.tipo as TipoCarga) ? (r.tipo as TipoCarga) : 'caixa',
      palavrasChave: Array.isArray(r.palavrasChave) ? r.palavrasChave.map(String).filter(Boolean) : [],
      tetoQuantidade: Number.isFinite(r.tetoQuantidade) && (r.tetoQuantidade as number) > 0 ? (r.tetoQuantidade as number) : undefined,
    });
  }
  if (!out.some((x) => x.id === 'outro')) {
    out.push({ ...PRODUTOS_PADRAO.find((x) => x.id === 'outro')! });
  }
  return out;
}

/** Catálogo vigente da empresa: o editado pelo dono na config, ou o padrão. */
export function catalogoProdutos(cfg?: Pick<Config, 'produtos'> | null): ProdutoPadrao[] {
  return catalogoValido(cfg?.produtos) ?? PRODUTOS_PADRAO;
}

export type NivelQuantidade = 'ok' | 'alerta' | 'bloqueio';
export interface AvaliacaoQuantidade {
  nivel: NivelQuantidade;
  teto: number; // limiar de alerta usado
  tetoDuro: number; // limiar de bloqueio
  motivos: string[];
}

/** Trava contra erro de digitação no recebimento (ex.: 4.000 sacas em vez de
    400). Acima do teto do produto (ou do limite da config) pede confirmação
    explícita; acima do dobro, bloqueia — o dono pode subir o teto no
    catálogo se a operação realmente recebe mais que isso. Peso/cubagem
    acima da capacidade da viagem também alertam, mesmo com quantidade sã. */
export function avaliarQuantidadeLote(args: {
  quantidade: number;
  produto?: Pick<ProdutoPadrao, 'nome' | 'unidade' | 'tetoQuantidade'> | null;
  limiteConfig?: number;
  pesoKg?: number;
  m3?: number;
  limiteKgViagem?: number;
  capM3Viagem?: number;
}): AvaliacaoQuantidade {
  const teto = args.produto?.tetoQuantidade && args.produto.tetoQuantidade > 0
    ? args.produto.tetoQuantidade
    : (args.limiteConfig && args.limiteConfig > 0 ? args.limiteConfig : LIMITE_QUANTIDADE_LOTE_PADRAO);
  const tetoDuro = teto * FATOR_TETO_DURO;
  const motivos: string[] = [];
  let nivel: NivelQuantidade = 'ok';
  const unidade = args.produto?.unidade ?? 'unidades';
  if (args.quantidade > tetoDuro) {
    nivel = 'bloqueio';
    motivos.push(`${fmtNum(args.quantidade)} ${unidade} passa do teto de ${fmtNum(tetoDuro)} ${unidade} para este produto. Se não for erro de digitação, o dono pode subir o teto em Configurações → Catálogo de produtos.`);
  } else if (args.quantidade > teto) {
    nivel = 'alerta';
    motivos.push(`${fmtNum(args.quantidade)} ${unidade} é bem mais que o usual (alerta acima de ${fmtNum(teto)}). Confira se não é um zero a mais.`);
  }
  if (args.pesoKg != null && args.limiteKgViagem && args.pesoKg > args.limiteKgViagem) {
    if (nivel === 'ok') nivel = 'alerta';
    motivos.push(`O peso do lote (${fmtNum(args.pesoKg)} kg) sozinho passa do limite de carga da viagem (${fmtNum(args.limiteKgViagem)} kg).`);
  }
  if (args.m3 != null && args.capM3Viagem && args.m3 > args.capM3Viagem) {
    if (nivel === 'ok') nivel = 'alerta';
    motivos.push(`A cubagem do lote (${fmtNum(args.m3, 1)} m³) sozinha passa da capacidade do porão (${fmtNum(args.capM3Viagem, 1)} m³).`);
  }
  return { nivel, teto, tetoDuro, motivos };
}

const arred3 = (v: number) => Math.round(v * 1000) / 1000;

/** Divide um lote: separa `quantidade` unidades numa carga nova (outra zona,
    entrega parcial, avaria/recusa parcial), com peso e cubagem proporcionais.
    O restante absorve o arredondamento, então quantidade, peso e cubagem
    somados das duas partes são exatamente os do lote original.
    Devolve a lista de cargas nova, ou null se a divisão não é válida
    (quantidade fora de 0..total, ou separar o lote inteiro — aí é só mover). */
export function dividirLote(
  cargas: Carga[],
  id: string,
  quantidade: number,
  parte: Partial<Pick<Carga, 'zona' | 'status' | 'canhoto' | 'ocorrencia' | 'statusAntes'>> = {},
  agoraMs = Date.now(),
  novoId: () => string = () => novoCodigo('NG'),
): { cargas: Carga[]; restante: Carga; separada: Carga } | null {
  const original = cargas.find((c) => c.id === id && !c.removido);
  if (!original) return null;
  const total = original.quantidade ?? 1;
  if (!(quantidade > 0) || quantidade >= total) return null;
  const fracao = quantidade / total;
  const pesoParte = arred3(original.peso * fracao);
  const m3Parte = arred3(original.m3 * fracao);
  const separada: Carga = {
    ...original,
    id: novoId(),
    lotePaiId: original.lotePaiId ?? original.id,
    quantidade,
    peso: pesoParte,
    m3: m3Parte,
    zona: parte.zona !== undefined ? parte.zona : original.zona,
    status: parte.status ?? original.status,
    canhoto: parte.canhoto,
    ocorrencia: parte.ocorrencia,
    statusAntes: parte.statusAntes,
    criadoEm: agoraMs,
    atualizadoEm: agoraMs,
  };
  const restante: Carga = {
    ...original,
    quantidade: arred3(total - quantidade),
    peso: arred3(original.peso - pesoParte),
    m3: arred3(original.m3 - m3Parte),
    atualizadoEm: agoraMs,
  };
  return {
    cargas: cargas.map((c) => (c.id === id ? restante : c)).concat(separada),
    restante,
    separada,
  };
}

/** Entrega parcial (ou total) de um lote com canhoto próprio da parte
    entregue; o restante segue embarcado/porto com a etiqueta original. */
export function entregarQuantidade(
  cargas: Carga[], id: string, quantidade: number, canhoto: Canhoto, agoraMs = Date.now(),
): { cargas: Carga[]; entregue: Carga; restante: Carga | null } | null {
  const original = cargas.find((c) => c.id === id && !c.removido);
  if (!original || original.status === 'entregue') return null;
  const total = original.quantidade ?? 1;
  if (!(quantidade > 0) || quantidade > total) return null;
  const cn: Canhoto = { ...canhoto, quantidade };
  if (quantidade >= total) {
    const entregue: Carga = { ...original, status: 'entregue', zona: null, canhoto: cn, atualizadoEm: agoraMs };
    return { cargas: cargas.map((c) => (c.id === id ? entregue : c)), entregue, restante: null };
  }
  const div = dividirLote(cargas, id, quantidade, { status: 'entregue', zona: null, canhoto: cn }, agoraMs);
  return div ? { cargas: div.cargas, entregue: div.separada, restante: div.restante } : null;
}

/** Avaria/recusa parcial: a parte afetada vira ocorrência (com a quantidade
    no texto) e o restante segue o fluxo normal. A parte fica na zona em que
    está — recusada/avariada continua a bordo até resolver. */
export function ocorrenciaQuantidade(
  cargas: Carga[], id: string, quantidade: number, texto: string, agoraMs = Date.now(),
): { cargas: Carga[]; afetada: Carga; restante: Carga | null } | null {
  const original = cargas.find((c) => c.id === id && !c.removido);
  if (!original || original.status === 'entregue') return null;
  const total = original.quantidade ?? 1;
  if (!(quantidade > 0) || quantidade > total) return null;
  const rotulo = quantidade < total
    ? `${texto} — ${fmtNum(quantidade)} de ${fmtNum(total)} ${original.unidade ?? 'unidades'}`
    : texto;
  if (quantidade >= total) {
    const afetada: Carga = {
      ...original, status: 'ocorrencia',
      statusAntes: original.status === 'ocorrencia' ? original.statusAntes : original.status,
      ocorrencia: rotulo, atualizadoEm: agoraMs,
    };
    return { cargas: cargas.map((c) => (c.id === id ? afetada : c)), afetada, restante: null };
  }
  const div = dividirLote(cargas, id, quantidade, {
    status: 'ocorrencia', ocorrencia: rotulo,
    statusAntes: original.status === 'ocorrencia' ? original.statusAntes : original.status,
  }, agoraMs);
  return div ? { cargas: div.cargas, afetada: div.separada, restante: div.restante } : null;
}
