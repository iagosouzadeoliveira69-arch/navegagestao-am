/* Regras de negócio do NavegaGestão AM.
   Este arquivo é a fonte única das regras: o protótipo HTML, este app React
   e o futuro backend Supabase devem concordar com o que está aqui. */

export type Papel = 'dono' | 'comandante' | 'conferente' | 'bilheteiro';
export type Cenario = 'cheia' | 'vazante' | 'seca';
export type StatusVolume = 'porto' | 'embarcado' | 'entregue' | 'ocorrencia';

export interface Carga {
  id: string;
  nome: string;
  destino: string;
  peso: number; // kg
  m3: number;
  tipo: 'frágil' | 'pesada' | 'fardo' | 'caixa';
  zona: string | null;
  status: StatusVolume;
  recebedor?: string;
}

export interface Estado {
  etapa: number;
  cenario: Cenario;
  consultoria: boolean;
  papel: Papel;
  combustivel: { sentido: 'subindo' | 'descendo'; pesoT: number; rpm: number; diesel: number };
  cargas: Carga[];
}

export const DESTINOS = ['Coari', 'Tefé', 'Tabatinga'];
export const DEST_COR: Record<string, string> = { Coari: '#0e9f6e', Tefé: '#2563eb', Tabatinga: '#7c3aed' };
export const FRETE_KG: Record<string, number> = { Coari: 1.5, Tefé: 2.1, Tabatinga: 3.4 };
/* Frete por cubagem (R$/m³): cobra-se o maior entre peso e volume, como no mercado. */
export const FRETE_M3: Record<string, number> = { Coari: 420, Tefé: 560, Tabatinga: 860 };
export const CAP_M3 = 180;
export const CAP_ZONA_M3 = CAP_M3 / 6;
export const HORAS_VIAGEM = 68;

export const CENARIOS: Record<Cenario, { nome: string; regua: number; limiteT: number; taxaSeca: number; transbordo: boolean }> = {
  cheia: { nome: 'Cheia Normal', regua: 27.4, limiteT: 60, taxaSeca: 0, transbordo: false },
  vazante: { nome: 'Vazante Moderada', regua: 21.8, limiteT: 48, taxaSeca: 0.08, transbordo: false },
  seca: { nome: 'Seca Crítica', regua: 15.9, limiteT: 36, taxaSeca: 0.18, transbordo: true },
};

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

/* ---------- Papéis: quem usa, o que vê, o que ganha ---------- */
export interface InfoPapel {
  nome: string;
  ico: string;
  modulos: string[]; // módulos visíveis para o papel
  podeEditar: string[]; // módulos em que pode alterar dados
  ganhoCurto: string;
  ganhoLongo: string;
}
export const PAPEIS: Record<Papel, InfoPapel> = {
  dono: {
    nome: 'Dono / Gestor',
    ico: '👑',
    modulos: ['painel', 'recebimento', 'estufagem', 'volumes', 'combustivel', 'seca', 'dre'],
    podeEditar: ['painel', 'recebimento', 'estufagem', 'volumes', 'combustivel', 'seca', 'dre'],
    ganhoCurto: 'Enxerga margem e ocupação antes de soltar as amarras; acaba a viagem no prejuízo descoberto só no fim do mês.',
    ganhoLongo: 'Histórico por rota e estação para precificar frete, negociar diesel e sustentar crédito e investimento em frota.',
  },
  comandante: {
    nome: 'Comandante',
    ico: '🧭',
    modulos: ['painel', 'estufagem', 'combustivel', 'seca'],
    podeEditar: ['painel', 'combustivel', 'seca'],
    ganhoCurto: 'Calado, equilíbrio e cenário do rio na tela: decide carga e rotação com número, não com olhômetro; menos encalhe e menos diesel queimado à toa.',
    ganhoLongo: 'Registro de viagens e consumo vira prova de boa gestão e base para manutenção preventiva do motor.',
  },
  conferente: {
    nome: 'Conferente / Gestor de Mercadorias',
    ico: '📦',
    modulos: ['recebimento', 'estufagem', 'volumes', 'painel'],
    podeEditar: ['recebimento', 'estufagem', 'volumes'],
    ganhoCurto: 'Estufagem LIFO guiada e baixa com canhoto: fim do remanejamento de porão, do extravio sem registro e da discussão na entrega.',
    ganhoLongo: 'Produtividade medida por escala e histórico de ocorrências protegem o conferente e valorizam seu trabalho.',
  },
  bilheteiro: {
    nome: 'Bilheteiro / Agente',
    ico: '🎟️',
    modulos: ['painel', 'recebimento', 'volumes'],
    podeEditar: ['recebimento', 'volumes'],
    ganhoCurto: 'Sabe lotação e previsão de chegada para vender sem superlotar e avisar quem espera no porto.',
    ganhoLongo: 'Vendas e encomendas registradas por agente viram comissão justa e carteira de clientes da linha.',
  },
};

export function seed(): Estado {
  return {
    etapa: 1,
    cenario: 'cheia',
    consultoria: false,
    papel: 'dono',
    combustivel: { sentido: 'subindo', pesoT: 42, rpm: 1400, diesel: 6.8 },
    cargas: [
      { id: 'NG-1001', recebedor: 'Mercadinho Central — Tabatinga', nome: 'Fardos de arroz 50kg', destino: 'Tabatinga', peso: 9000, m3: 16, tipo: 'fardo', zona: 'popa-bb', status: 'embarcado' },
      { id: 'NG-1002', recebedor: 'Distribuidora Alto Solimões', nome: 'Caixas de óleo de soja', destino: 'Tabatinga', peso: 6500, m3: 14, tipo: 'caixa', zona: 'popa-be', status: 'embarcado' },
      { id: 'NG-1003', recebedor: 'Constrular Tefé', nome: 'Material de construção', destino: 'Tefé', peso: 8000, m3: 12, tipo: 'pesada', zona: 'meio-bb', status: 'embarcado' },
      { id: 'NG-1004', recebedor: 'Eletro Lar Tefé', nome: 'Eletrodomésticos (frágil)', destino: 'Tefé', peso: 2400, m3: 18, tipo: 'frágil', zona: 'meio-be', status: 'embarcado' },
      { id: 'NG-1005', recebedor: 'Bar do Porto — Coari', nome: 'Bebidas engradadas', destino: 'Coari', peso: 5200, m3: 15, tipo: 'caixa', zona: 'proa-bb', status: 'embarcado' },
      { id: 'NG-1006', recebedor: 'Retirada no porto — Coari', nome: 'Encomendas e-commerce', destino: 'Coari', peso: 900, m3: 9, tipo: 'caixa', zona: null, status: 'porto' },
      { id: 'NG-1007', recebedor: 'Padaria Trigo Real — Tefé', nome: 'Fardos de açúcar', destino: 'Tefé', peso: 7000, m3: 13, tipo: 'fardo', zona: null, status: 'porto' },
      { id: 'NG-1008', recebedor: 'Oficina Naval Tabatinga', nome: 'Peças e motores (pesada)', destino: 'Tabatinga', peso: 4800, m3: 8, tipo: 'pesada', zona: null, status: 'porto' },
      { id: 'NG-1009', recebedor: 'Farmácia Saúde — Coari', nome: 'Medicamentos (frágil)', destino: 'Coari', peso: 350, m3: 3, tipo: 'frágil', zona: null, status: 'porto' },
      { id: 'NG-1010', recebedor: 'Móveis Planejados BC', nome: 'Móveis desmontados', destino: 'Tabatinga', peso: 3100, m3: 22, tipo: 'caixa', zona: null, status: 'porto' },
    ],
  };
}

/* ---------- Cálculos ---------- */
export const embarcadas = (s: Estado) => s.cargas.filter((c) => c.zona);
export const pesoTotalKg = (s: Estado) => embarcadas(s).reduce((a, c) => a + c.peso, 0);
export const cubagemTotal = (s: Estado) => embarcadas(s).reduce((a, c) => a + c.m3, 0);
export const limiteKg = (s: Estado) => CENARIOS[s.cenario].limiteT * 1000;
export const valorFreteCarga = (c: Carga) =>
  Math.max(c.peso * FRETE_KG[c.destino], c.m3 * FRETE_M3[c.destino]);
export const freteBase = (s: Estado) => embarcadas(s).reduce((a, c) => a + valorFreteCarga(c), 0);

export function consumoLh(sentido: 'subindo' | 'descendo', pesoT: number, rpm: number) {
  const base = sentido === 'subindo' ? 78 : 55;
  return base * (1 + pesoT * 0.004) * Math.pow(rpm / 1200, 3);
}
export function custoDieselViagem(s: Estado) {
  const f = s.combustivel;
  return consumoLh(f.sentido, f.pesoT, f.rpm) * HORAS_VIAGEM * f.diesel;
}

export function violacoesLIFO(s: Estado) {
  const out: { a: Carga; b: Carga }[] = [];
  for (const a of embarcadas(s)) {
    const za = ZONAS.find((z) => z.id === a.zona)!;
    for (const b of embarcadas(s)) {
      if (a.id === b.id) continue;
      const zb = ZONAS.find((z) => z.id === b.zona)!;
      if (DESTINOS.indexOf(a.destino) < DESTINOS.indexOf(b.destino) && za.ordem < zb.ordem) out.push({ a, b });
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

export function calcDRE(s: Estado) {
  const cen = CENARIOS[s.cenario];
  const fretes = freteBase(s);
  const taxaSeca = fretes * cen.taxaSeca;
  const passagens = 26000;
  const receita = fretes + taxaSeca + passagens;
  const custos: [string, number][] = [
    ['⛽ Diesel', custoDieselViagem(s)],
    ['🏗️ Estiva e carregadores', 4200],
    ['🍲 Rancho e alimentação da tripulação', 3600],
    ['🧾 Taxas portuárias e despacho', 1850],
    ['🔧 Manutenção (rateio por viagem)', 2900],
    ['👨‍✈️ Tripulação (diárias da viagem)', 9800],
  ];
  if (cen.transbordo) custos.push(['🚤 Transbordo na seca (baldeio)', 6500]);
  const totalCustos = custos.reduce((a, c) => a + c[1], 0);
  const lucro = receita - totalCustos;
  return {
    receitas: [['📦 Fretes de carga', fretes], ...(taxaSeca ? [['🏜️ Taxa de seca', taxaSeca] as [string, number]] : []), ['🎟️ Passagens', passagens]] as [string, number][],
    custos,
    receita,
    totalCustos,
    lucro,
    margem: receita ? (lucro / receita) * 100 : 0,
  };
}

export const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const fmtNum = (v: number, d = 0) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
