import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  CAP_M3, CAP_ZONA_M3, CENARIOS, DESTINOS, DEST_COR, ETAPAS, FRETE_KG, FRETE_M3, HORAS_VIAGEM, PAPEIS, STATUS_LABEL, ZONAS,
  calcDRE, consumoLh, cubagemTotal, embarcadas, fmtBRL, fmtNum, freteBase, limiteKg,
  pesoTotalKg, seed, valorFreteCarga, violacoesLIFO,
  type Carga, type Cenario, type Estado, type Papel,
} from './lib/domain';
import { modoOnline } from './lib/supabase';

const KEY = 'navegagestao-am-v2';
const MODULOS = [
  { id: 'painel', ico: '📊', nome: 'Painel Executivo' },
  { id: 'recebimento', ico: '🏷️', nome: 'Recebimento & Bipagem' },
  { id: 'estufagem', ico: '🧩', nome: 'Estufagem LIFO' },
  { id: 'volumes', ico: '📦', nome: 'Volumes & Entregas' },
  { id: 'combustivel', ico: '⛽', nome: 'Combustível' },
  { id: 'seca', ico: '🏜️', nome: 'Contingência Seca' },
  { id: 'dre', ico: '💰', nome: 'DRE por Viagem' },
];

function carregar(): Estado {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...seed(), ...JSON.parse(raw) };
  } catch { /* ignora e usa a demonstração */ }
  return seed();
}

export default function App() {
  const [S, setS] = useState<Estado>(carregar);
  const [modulo, setModulo] = useState('painel');
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [zonaSobre, setZonaSobre] = useState<string | null>(null);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(S)); }, [S]);
  useEffect(() => { document.body.classList.toggle('consultoria', S.consultoria); }, [S.consultoria]);

  const papel = PAPEIS[S.papel];
  const modulosVisiveis = MODULOS.filter((m) => papel.modulos.includes(m.id));
  const moduloAtivo = papel.modulos.includes(modulo) ? modulo : papel.modulos[0];
  const podeEditar = papel.podeEditar.includes(moduloAtivo);

  const dre = useMemo(() => calcDRE(S), [S]);
  const cen = CENARIOS[S.cenario];

  function moverCarga(id: string, zona: string | null) {
    if (!PAPEIS[S.papel].podeEditar.includes('estufagem')) return;
    setS((s) => ({
      ...s,
      cargas: s.cargas.map((c) => c.id !== id ? c : {
        ...c, zona,
        status: zona && c.status === 'porto' ? 'embarcado' : !zona && c.status === 'embarcado' ? 'porto' : c.status,
      }),
    }));
    setSelecionada(null);
  }

  const notaConsultoria = (curto: string, longo: string) => (
    <div className="consultoria-note">
      <h3>💡 Modo Consultoria — o que isto economiza</h3>
      <div className="cols">
        <p><b>Curto prazo (0–3 meses):</b> {curto}</p>
        <p><b>Longo prazo (3–12 meses):</b> {longo}</p>
      </div>
    </div>
  );

  const cartaoCarga = (c: Carga) => (
    <div key={c.id}
      className={`cargo ${selecionada === c.id ? 'selected' : ''} ${arrastando === c.id ? 'dragging' : ''}`}
      draggable={papel.podeEditar.includes('estufagem')}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.id); setArrastando(c.id); }}
      onDragEnd={() => setArrastando(null)}
      onClick={() => {
        if (c.zona) moverCarga(c.id, null);
        else setSelecionada(selecionada === c.id ? null : c.id);
      }}
      data-tip={c.zona ? 'Clique para devolver ao porto' : 'Arraste para uma zona da balsa'}>
      <div className="c-top">
        <span className="c-name">{c.nome}</span>
        <span className="dest" style={{ background: DEST_COR[c.destino] }}>{c.destino}</span>
      </div>
      <div className="c-meta"><span className="qr">{c.id}</span> · {fmtNum(c.peso)} kg · {c.m3} m³ · {c.tipo}</div>
    </div>
  );

  /* ---------------- Módulo 1 ---------------- */
  const occ = (cubagemTotal(S) / CAP_M3) * 100;
  const lh = consumoLh(S.combustivel.sentido, S.combustivel.pesoT, S.combustivel.rpm);
  const kpis = [
    {
      label: 'Ocupação da balsa', tip: 'Cubagem embarcada ÷ cubagem útil do porão',
      value: fmtNum(occ) + '%', sub: `${fmtNum(cubagemTotal(S))} m³ de ${CAP_M3} m³ úteis`,
      pct: Math.min(occ, 100), cor: occ >= 80 ? 'var(--emerald)' : occ >= 55 ? '#f59e0b' : 'var(--coral)',
      orcado: '85%', realizado: fmtNum(occ) + '%',
      tag: occ >= 80 ? ['tag-ok', 'Na meta'] : ['tag-warn', 'Abaixo da meta'],
    },
    {
      label: 'Consumo de combustível', tip: 'Litros por hora no regime atual do simulador',
      value: fmtNum(lh) + ' L/h',
      sub: `${fmtBRL((lh * HORAS_VIAGEM * S.combustivel.diesel) / Math.max(pesoTotalKg(S) / 1000, 0.1))} de diesel por tonelada`,
      pct: Math.min((lh / 160) * 100, 100), cor: lh <= 100 ? 'var(--emerald)' : lh <= 130 ? '#f59e0b' : 'var(--coral)',
      orcado: '95 L/h', realizado: fmtNum(lh) + ' L/h',
      tag: lh <= 100 ? ['tag-ok', 'Econômico'] : ['tag-bad', 'Acima da meta'],
    },
    {
      label: 'Margem líquida da viagem', tip: 'Lucro do DRE sobre a receita total',
      value: fmtBRL(dre.lucro), sub: `Margem de ${fmtNum(dre.margem, 1)}% sobre ${fmtBRL(dre.receita)}`,
      pct: Math.max(Math.min(dre.margem * 3, 100), 0), cor: dre.lucro >= 0 ? 'var(--emerald)' : 'var(--coral)',
      orcado: fmtBRL(18500), realizado: fmtBRL(dre.lucro),
      tag: dre.lucro >= 12000 ? ['tag-ok', 'Saudável'] : dre.lucro >= 0 ? ['tag-warn', 'Apertada'] : ['tag-bad', 'Prejuízo'],
    },
    {
      label: 'Nível do rio — régua', tip: 'Régua fluviométrica de referência (demonstração)',
      value: fmtNum(cen.regua, 1) + ' m', sub: `Cenário: ${cen.nome} · calado máx. ${cen.limiteT} t`,
      pct: (cen.regua / 30) * 100,
      cor: S.cenario === 'cheia' ? 'var(--emerald)' : S.cenario === 'vazante' ? '#f59e0b' : 'var(--coral)',
      orcado: '≥ 24 m', realizado: fmtNum(cen.regua, 1) + ' m',
      tag: S.cenario === 'cheia' ? ['tag-ok', 'Navegação plena'] : S.cenario === 'vazante' ? ['tag-warn', 'Atenção'] : ['tag-bad', 'Seca crítica'],
    },
  ];

  const painel = (
    <section className="module active">
      <div className="mod-head">
        <h2>Painel Executivo — Visão do Dono</h2>
        <p>Os quatro números que decidem se a viagem dá lucro, <b>orçado × realizado</b>. Você está vendo como <b>{papel.ico} {papel.nome}</b> — troque o perfil no topo para ver o sistema pelos olhos de cada função.</p>
      </div>
      {notaConsultoria(
        'enxergar ocupação e margem antes de soltar as amarras evita viagem no prejuízo. Economia típica: R$ 3–8 mil por viagem.',
        'histórico por rota e estação permite precificar frete com margem garantida: +6 a 12 pontos de margem na linha.')}
      <div className="card" style={{ marginBottom: 16, borderColor: '#bfe8d6', background: 'var(--emerald-bg)' }}>
        <h3 style={{ fontSize: 16, marginBottom: 6 }}>{papel.ico} O que o {papel.nome} ganha com o sistema</h3>
        <p style={{ fontSize: 14, lineHeight: 1.55 }}><b>Agora:</b> {papel.ganhoCurto}<br /><b>Com o tempo:</b> {papel.ganhoLongo}</p>
      </div>
      <div className="grid grid-kpi">
        {kpis.map((k) => (
          <div className="card" key={k.label} data-tip={k.tip}>
            <div className="kpi-label">{k.label}<span className={`tag ${k.tag[0]}`}>{k.tag[1]}</span></div>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
            <div className="bar"><i style={{ width: k.pct + '%', background: k.cor }} /></div>
            <div className="vs"><span>Orçado <b>{k.orcado}</b></span><span>Realizado <b>{k.realizado}</b></span></div>
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ fontSize: 16, marginBottom: 6 }}>Etapas da viagem</h3>
        <p className="hint" style={{ margin: '0 0 8px' }}>Clique em uma etapa para marcar onde a embarcação está agora.</p>
        <div className="timeline">
          {ETAPAS.map((e, i) => (
            <button key={e.nome}
              className={`tl-step ${i < S.etapa ? 'done' : i === S.etapa ? 'current' : ''}`}
              onClick={() => podeEditar && setS({ ...S, etapa: i })}
              data-tip="Clique para marcar esta etapa">
              <div className="tl-dot">{i < S.etapa ? '✓' : e.ico}</div>
              <div className="tl-name">{e.nome}</div>
              <div className="tl-desc">{e.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );

  /* ---------------- Módulo 2 ---------------- */
  const pesoT = pesoTotalKg(S) / 1000;
  const limT = limiteKg(S) / 1000;
  const bb = embarcadas(S).filter((c) => c.zona!.endsWith('-bb')).reduce((a, c) => a + c.peso, 0);
  const be = embarcadas(S).filter((c) => c.zona!.endsWith('-be')).reduce((a, c) => a + c.peso, 0);
  const totLados = Math.max(bb + be, 1);
  const difLados = (Math.abs(bb - be) / totLados) * 100;
  const viol = violacoesLIFO(S);

  const estufagem = (
    <section className="module active">
      <div className="mod-head">
        <h2>Estufagem Inteligente — o "Tetris" da Balsa</h2>
        <p><b>Arraste</b> cada carga para uma zona (ou clique na carga e depois na zona). Regra <b>LIFO</b>: primeira parada perto da <b>boca/proa</b>; última parada no <b>fundo/popa</b>. Clique numa carga embarcada para devolvê-la ao porto.{!podeEditar && ' (Seu perfil só visualiza este módulo.)'}</p>
      </div>
      {notaConsultoria(
        'fim do remanejamento de porão em cada porto: 40–90 min a menos por escala e menos avaria.',
        'cubagem aproveitada de ~70% para ~90% sem trocar de embarcação: mais frete por viagem com o mesmo custo fixo.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
        {viol.map((v, i) => (
          <div className="alert alert-bad" key={i}>🚨 <span><b>Violação LIFO:</b> “{v.a.nome}” desce em <b>{v.a.destino}</b>, mas está atrás de carga de <b>{v.b.destino}</b>. Em {v.a.destino} a equipe terá de remexer o porão. Mova-a para perto da boca/proa.</span></div>
        ))}
        {pesoT > limT && (
          <div className="alert alert-bad">⛔ <span><b>Calado excedido:</b> {fmtNum(pesoT, 1)} t embarcadas contra limite de {limT} t ({cen.nome}). Retire {fmtNum(pesoT - limT, 1)} t ou programe transbordo.</span></div>
        )}
        {occ > 100 && (
          <div className="alert alert-bad">📦 <span><b>Cubagem excedida:</b> {fmtNum(cubagemTotal(S))} m³ em porão de {CAP_M3} m³ úteis.</span></div>
        )}
        {!viol.length && pesoT <= limT && occ <= 100 && embarcadas(S).length > 0 && (
          <div className="alert alert-ok">✅ <span><b>Estufagem aprovada:</b> ordem LIFO respeitada, peso dentro do calado e lados equilibrados.</span></div>
        )}
      </div>
      <div className="stow-wrap">
        <div className="card">
          <h3 style={{ fontSize: 16, marginBottom: 4 }}>🏗️ Cargas pendentes no porto</h3>
          <p className="hint" style={{ margin: '0 0 12px' }}>Arraste para a balsa ou clique para selecionar.</p>
          <div className="cargo-list">
            {S.cargas.filter((c) => !c.zona).map(cartaoCarga)}
            {S.cargas.every((c) => c.zona) && <div className="zone-empty">🎉 Todas as cargas embarcadas!</div>}
          </div>
        </div>
        <div>
          <div className="ship">
            <div className="ship-head"><span>⬅ Popa / Fundo</span><span>Planta baixa do porão</span><span>Boca / Proa ➡</span></div>
            <div className="zones">
              {ZONAS.map((z) => {
                const itens = S.cargas.filter((c) => c.zona === z.id);
                return (
                  <div key={z.id} className={`zone ${zonaSobre === z.id ? 'over' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setZonaSobre(z.id); }}
                    onDragLeave={() => setZonaSobre(null)}
                    onDrop={(e) => { e.preventDefault(); setZonaSobre(null); moverCarga(e.dataTransfer.getData('text/plain'), z.id); }}
                    onClick={() => { if (selecionada) moverCarga(selecionada, z.id); }}>
                    <h4>{z.nome} · {z.lado}<span>{fmtNum(itens.reduce((a, c) => a + c.peso, 0) / 1000, 1)} t</span></h4>
                    <div className="bar" style={{ margin: '0 0 4px', height: 7 }}>
                      <i style={{ width: Math.min(itens.reduce((a, c) => a + c.m3, 0) / CAP_ZONA_M3 * 100, 100) + '%', background: itens.reduce((a, c) => a + c.m3, 0) > CAP_ZONA_M3 ? 'var(--coral)' : 'var(--emerald)' }} />
                    </div>
                    <div className="vs" style={{ marginBottom: 8 }}>
                      <span>{fmtNum(itens.reduce((a, c) => a + c.m3, 0), 1)} / {fmtNum(CAP_ZONA_M3)} m³</span>
                      <span>livre: <b>{fmtNum(Math.max(CAP_ZONA_M3 - itens.reduce((a, c) => a + c.m3, 0), 0), 1)} m³</b></span>
                    </div>
                    {itens.map(cartaoCarga)}
                    {!itens.length && <div className="zone-empty">Solte cargas aqui</div>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="meters">
            <div className="card meter">
              <h4>Ocupação física (cubagem)</h4>
              <div className="m-val">{fmtNum(occ)}%</div>
              <div className="bar"><i style={{ width: Math.min(occ, 100) + '%', background: occ > 100 ? 'var(--coral)' : occ >= 80 ? 'var(--emerald)' : '#f59e0b' }} /></div>
              <div className="vs"><span>{fmtNum(cubagemTotal(S))} m³ de {CAP_M3} m³ úteis</span></div>
            </div>
            <div className="card meter">
              <h4>Peso total × limite de calado</h4>
              <div className="m-val">{fmtNum(pesoT, 1)} t</div>
              <div className="bar"><i style={{ width: Math.min((pesoT / limT) * 100, 100) + '%', background: pesoT > limT ? 'var(--coral)' : pesoT > limT * 0.9 ? '#f59e0b' : 'var(--navy3)' }} /></div>
              <div className="vs"><span>Limite ({cen.nome}): {limT} t</span></div>
            </div>
            <div className="card meter">
              <h4>Equilíbrio bombordo × boreste</h4>
              <div className="balance">
                <div className="bb" style={{ width: (bb / totLados) * 100 + '%' }} />
                <div className="be" style={{ width: (be / totLados) * 100 + '%' }} />
              </div>
              <div className="vs">
                <span>🔵 Bombordo <b>{fmtNum((bb / totLados) * 100)}%</b></span>
                <span>🟠 Boreste <b>{fmtNum((be / totLados) * 100)}%</b></span>
              </div>
              <p className="hint">{difLados <= 10 ? '✅ Embarcação equilibrada (diferença ≤ 10%).' : `⚠️ Diferença de ${fmtNum(difLados)}% entre os lados — redistribua para não adernar.`}</p>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>🔍 Raio-X dos espaços da embarcação</h3>
            <p className="hint" style={{ margin: '0 0 10px' }}>Cada compartimento com ocupação e espaço livre. Ordem de saída: <b>boca/proa sai primeiro</b> (primeira parada), <b>fundo/popa sai por último</b> (última parada). Amanhã, com a foto da planta real da Samaúma, estes compartimentos viram o desenho fiel da embarcação.</p>
            <div className="vs">
              <span>Espaço livre total: <b>{fmtNum(Math.max(CAP_M3 - cubagemTotal(S), 0), 1)} m³</b> de {CAP_M3} m³</span>
              <span>Valor já embarcado: <b>{fmtBRL(embarcadas(S).reduce((a, c) => a + valorFreteCarga(c), 0))}</b></span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  /* ---------------- Módulo 3 ---------------- */
  const entregues = S.cargas.filter((c) => c.status === 'entregue').length;
  const ocorr = S.cargas.filter((c) => c.status === 'ocorrencia').length;
  function avancarStatus(c: Carga) {
    if (!papel.podeEditar.includes('volumes')) return;
    const ordem = ['porto', 'embarcado', 'entregue'] as const;
    setS((s) => ({
      ...s,
      cargas: s.cargas.map((x) => {
        if (x.id !== c.id) return x;
        if (x.status === 'ocorrencia') return { ...x, status: 'embarcado' as const };
        const i = ordem.indexOf(x.status as typeof ordem[number]);
        const novo = ordem[Math.min(i + 1, ordem.length - 1)];
        return { ...x, status: novo, zona: novo === 'embarcado' && !x.zona ? 'meio-bb' : x.zona };
      }),
    }));
  }
  const volumes = (
    <section className="module active">
      <div className="mod-head">
        <h2>Rastreabilidade de Volumes e Entregas Ribeirinhas</h2>
        <p>Cada volume tem código único e destino. <b>Clique no status</b> para avançar até o canhoto: entregou, baixou, faturou.</p>
      </div>
      {notaConsultoria(
        'fim da discussão "entregou ou não entregou": canhoto digital zera a maioria das reclamações e libera a cobrança no mesmo dia.',
        'histórico de entregas por município vira argumento comercial para contratos com prefeituras e distribuidoras.')}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ fontSize: 16 }}>Progresso das entregas da viagem</h3>
          <span className={`tag ${ocorr ? 'tag-bad' : entregues === S.cargas.length ? 'tag-ok' : 'tag-warn'}`}>
            {entregues} de {S.cargas.length} entregues{ocorr ? ` · ${ocorr} ocorrência(s)` : ''}
          </span>
        </div>
        <div className="bar" style={{ height: 14 }}><i style={{ width: (entregues / S.cargas.length) * 100 + '%', background: 'var(--emerald)' }} /></div>
        <p className="hint">Clique no status de cada volume para simular a operação; ⚠️ registra avaria/extravio.</p>
      </div>
      {DESTINOS.map((dest) => {
        const itens = S.cargas.filter((c) => c.destino === dest);
        if (!itens.length) return null;
        return (
          <div className="card vol-group" key={dest}>
            <h3>
              <span className="dest" style={{ background: DEST_COR[dest] }}>{dest}</span>
              <span style={{ fontSize: 13, color: 'var(--slate)', fontWeight: 600 }}>
                {itens.length} volume(s) · {fmtNum(itens.reduce((a, c) => a + c.peso, 0))} kg
              </span>
            </h3>
            <table>
              <thead><tr><th>Código</th><th>Volume</th><th>Peso</th><th>Cubagem</th><th>Status (clique p/ avançar)</th><th></th></tr></thead>
              <tbody>
                {itens.map((c) => (
                  <tr key={c.id}>
                    <td><span className="qr">▦ {c.id}</span></td>
                    <td><b>{c.nome}</b><br /><span style={{ color: 'var(--slate)', fontSize: 12.5 }}>{c.tipo}{c.zona ? ' · zona ' + ZONAS.find((z) => z.id === c.zona)!.nome : ' · ainda no porto'}</span></td>
                    <td>{fmtNum(c.peso)} kg</td>
                    <td>{c.m3} m³</td>
                    <td><button className={`status-btn st-${c.status}`} onClick={() => avancarStatus(c)} data-tip="Clique para avançar o status">{STATUS_LABEL[c.status]}</button></td>
                    <td><button className="status-btn st-ocorrencia" data-tip="Registrar avaria ou extravio"
                      onClick={() => papel.podeEditar.includes('volumes') && setS((s) => ({
                        ...s,
                        cargas: s.cargas.map((x) => x.id === c.id ? { ...x, status: x.status === 'ocorrencia' ? 'embarcado' as const : 'ocorrencia' as const } : x),
                      }))}>⚠️</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );

  /* ---------------- Módulo 4 ---------------- */
  const f = S.combustivel;
  const lhMeta = consumoLh(f.sentido, f.pesoT, 1200);
  const economia = Math.max(lh - lhMeta, 0) * HORAS_VIAGEM * f.diesel;
  const setFuel = (patch: Partial<Estado['combustivel']>) =>
    podeEditar && setS((s) => ({ ...s, combustivel: { ...s.combustivel, ...patch } }));
  const combustivel = (
    <section className="module active">
      <div className="mod-head">
        <h2>Gestão de Combustível e Horímetro</h2>
        <p>Diesel é o maior custo da viagem. <b>Arraste os controles</b> e veja, em reais, quanto a rotação excessiva custa subindo contra a corrente.</p>
      </div>
      {notaConsultoria(
        'meta de RPM por trecho + horímetro conferido: 8–15% menos diesel sem atrasar a chegada de forma perceptível.',
        'curva de consumo por embarcação e estação orienta manutenção preventiva e a troca de motor na hora certa.')}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        <div className="card">
          <h3 style={{ fontSize: 16, marginBottom: 14 }}>🎚️ Simulador de consumo</h3>
          <div className="seg">
            <button className={f.sentido === 'subindo' ? 'on' : ''} onClick={() => setFuel({ sentido: 'subindo' })}>⬆️ Subindo (contra a corrente)</button>
            <button className={f.sentido === 'descendo' ? 'on' : ''} onClick={() => setFuel({ sentido: 'descendo' })}>⬇️ Descendo (a favor)</button>
          </div>
          <div className="slider-row">
            <label>Peso embarcado <output>{f.pesoT} t</output></label>
            <input type="range" min={0} max={60} step={1} value={f.pesoT} onChange={(e) => setFuel({ pesoT: Number(e.target.value) })} />
          </div>
          <div className="slider-row">
            <label>Rotação do motor <output>{fmtNum(f.rpm)} RPM</output></label>
            <input type="range" min={900} max={1800} step={25} value={f.rpm} onChange={(e) => setFuel({ rpm: Number(e.target.value) })} />
          </div>
          <div className="slider-row">
            <label>Preço do diesel <output>R$ {fmtNum(f.diesel, 2)}/L</output></label>
            <input type="range" min={5} max={9} step={0.1} value={f.diesel} onChange={(e) => setFuel({ diesel: Number(e.target.value) })} />
          </div>
          <p className="hint">Meta de rotação econômica: <b>1.200 RPM</b>. Acima disso, o consumo cresce com o cubo da rotação — a velocidade, não.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="kpi-label">Consumo estimado
              <span className={`tag ${f.rpm <= 1250 ? 'tag-ok' : f.rpm <= 1450 ? 'tag-warn' : 'tag-bad'}`}>
                {f.rpm <= 1250 ? 'Na meta econômica' : f.rpm <= 1450 ? 'Acima da meta' : 'Queimando dinheiro'}
              </span>
            </div>
            <div className="big-number">{fmtNum(lh)} L/h</div>
            <p className="kpi-sub">Viagem de {HORAS_VIAGEM} h {f.sentido === 'subindo' ? 'subindo o rio' : 'descendo o rio'} = {fmtNum(lh * HORAS_VIAGEM)} litros ≈ {fmtBRL(lh * HORAS_VIAGEM * f.diesel)} de diesel.</p>
            <div className="bar"><i style={{ width: Math.min((lh / 180) * 100, 100) + '%', background: f.rpm <= 1250 ? 'var(--emerald)' : f.rpm <= 1450 ? '#f59e0b' : 'var(--coral)' }} /></div>
            <div className="vs"><span>Meta: <b>{fmtNum(lhMeta)} L/h (1.200 RPM)</b></span><span>Real simulado: <b>{fmtNum(lh)} L/h ({fmtNum(f.rpm)} RPM)</b></span></div>
          </div>
          <div className="card" style={{ borderColor: economia > 0 ? '#f3ddae' : '#bfe8d6', background: economia > 0 ? '#fffaf0' : 'var(--emerald-bg)' }}>
            <div className="kpi-label">Economia ao voltar para a meta</div>
            <div className="big-number" style={{ color: 'var(--emerald)' }}>{fmtBRL(economia)}</div>
            <p className="kpi-sub">{economia > 0
              ? `por viagem, reduzindo de ${fmtNum(f.rpm)} para 1.200 RPM — sem trocar de motor, só com disciplina de rotação e horímetro conferido.`
              : 'Você já está na rotação econômica. É assim que se navega lucrando.'}</p>
          </div>
        </div>
      </div>
    </section>
  );

  /* ---------------- Módulo 5 ---------------- */
  const secaCards = [
    { label: 'Régua fluviométrica', value: fmtNum(cen.regua, 1) + ' m', sub: cen.nome, pct: (cen.regua / 30) * 100, cor: S.cenario === 'cheia' ? 'var(--emerald)' : S.cenario === 'vazante' ? '#f59e0b' : 'var(--coral)' },
    { label: 'Limite de calado (peso máx.)', value: cen.limiteT + ' t', sub: 'Aplicado automaticamente no Módulo 2', pct: (cen.limiteT / 60) * 100, cor: 'var(--navy3)' },
    { label: 'Taxa de seca no frete', value: '+' + fmtNum(cen.taxaSeca * 100) + '%', sub: cen.taxaSeca ? `Gera ${fmtBRL(freteBase(S) * cen.taxaSeca)} sobre o frete embarcado` : 'Sem taxa neste cenário', pct: (cen.taxaSeca / 0.18) * 100, cor: '#f59e0b' },
    { label: 'Transbordo (baldeio)', value: cen.transbordo ? 'Necessário' : 'Não', sub: cen.transbordo ? 'Trechos rasos Tefé → Tabatinga' : 'Balsa passa carregada', pct: cen.transbordo ? 100 : 8, cor: cen.transbordo ? 'var(--coral)' : 'var(--emerald)' },
  ];
  const seca = (
    <section className="module active">
      <div className="mod-head">
        <h2>Plano de Contingência para a Seca (Vazante)</h2>
        <p>O rio manda na operação. <b>Clique num cenário</b> e veja calado, transbordo e taxa de seca recalculados na hora — inclusive no DRE.</p>
      </div>
      {notaConsultoria(
        'taxa de seca calculada e comunicada antes do embarque evita prejuízo silencioso e discussão com o cliente no porto.',
        'plano sazonal com embarcações menores parceiras mantém a linha operando quando o concorrente para.')}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ fontSize: 16, marginBottom: 14 }}>🌊 Cenário hidrológico atual</h3>
        <div className="seg">
          {(['cheia', 'vazante', 'seca'] as Cenario[]).map((c) => (
            <button key={c}
              className={`${S.cenario === c ? 'on' : ''} ${c === 'vazante' ? 'warn' : c === 'seca' ? 'danger' : ''}`}
              onClick={() => podeEditar && setS({ ...S, cenario: c })}>
              {c === 'cheia' ? '🌧️ Cheia Normal' : c === 'vazante' ? '🌤️ Vazante Moderada' : '🏜️ Seca Crítica'}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
        {cen.transbordo && (
          <div className="alert alert-bad">🚤 <span><b>Alerta de transbordo (baldeio):</b> nos trechos rasos entre Tefé e Tabatinga, a balsa não passa carregada. Programe embarcações menores parceiras e avise os clientes de atraso de 12–24 h.</span></div>
        )}
        {pesoTotalKg(S) > limiteKg(S) && (
          <div className="alert alert-warn">⚖️ <span><b>Carga atual acima do calado do cenário:</b> {fmtNum(pesoT, 1)} t × limite de {cen.limiteT} t. Veja o Módulo 2 para retirar ou transbordar o excedente.</span></div>
        )}
        {!cen.transbordo && pesoTotalKg(S) <= limiteKg(S) && (
          <div className="alert alert-ok">✅ <span><b>Navegação plena:</b> calado de {cen.limiteT} t liberado, sem transbordo e sem taxa de seca neste cenário.</span></div>
        )}
      </div>
      <div className="grid grid-kpi">
        {secaCards.map((k) => (
          <div className="card" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value" style={{ fontSize: 30 }}>{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
            <div className="bar"><i style={{ width: Math.min(k.pct, 100) + '%', background: k.cor }} /></div>
          </div>
        ))}
      </div>
    </section>
  );

  /* ---------------- Módulo 6 ---------------- */
  const dreRows = (itens: [string, number][], cor: string) => {
    const max = Math.max(...itens.map((i) => i[1]), 1);
    return itens.map(([nome, valor]) => (
      <div className="dre-row" key={nome}>
        <span>{nome}</span>
        <div className="dre-bar"><i style={{ width: (valor / max) * 100 + '%', background: cor }} /></div>
        <span className="dre-val">{fmtBRL(valor)}</span>
      </div>
    ));
  };
  const dreMod = (
    <section className="module active">
      <div className="mod-head">
        <h2>DRE por Viagem — Raio-X Financeiro</h2>
        <p>Receita menos custo, <b>por viagem</b> — não no fim do mês. Os valores reagem à carga embarcada, ao cenário do rio e ao consumo simulado.</p>
      </div>
      {notaConsultoria(
        'descobrir qual rota e qual estação dão prejuízo de verdade — e corrigir preço ou frequência antes de sangrar o caixa.',
        'margem conhecida por linha sustenta crédito, investimento em frota e negociação com grandes embarcadores.')}
      <div className="card">
        <h3 style={{ fontSize: 16, marginBottom: 8 }}>Receitas</h3>
        {dreRows(dre.receitas, 'var(--emerald)')}
        <div className="dre-row" style={{ borderBottom: 'none' }}><b>Receita total</b><span /><span className="dre-val">{fmtBRL(dre.receita)}</span></div>
        <h3 style={{ fontSize: 16, margin: '20px 0 8px' }}>Custos da viagem</h3>
        {dreRows(dre.custos, 'var(--coral)')}
        <div className="dre-row" style={{ borderBottom: 'none' }}><b>Custo total</b><span /><span className="dre-val">{fmtBRL(dre.totalCustos)}</span></div>
        <div className="dre-total">
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: '#b9cddd' }}>Lucro líquido da viagem</div>
            <div className="hint" style={{ color: '#b9cddd', marginTop: 4 }}>
              Margem líquida de {fmtNum(dre.margem, 1)}% · cenário {cen.nome} · {fmtNum(pesoT, 1)} t embarcadas
            </div>
          </div>
          <div className="big-number" style={{ color: dre.lucro >= 0 ? '#34d399' : '#fca5a5' }}>{fmtBRL(dre.lucro)}</div>
        </div>
        <p className="hint">Valores de demonstração. Frete sobre a carga do Módulo 2; diesel sobre o simulador do Módulo 4; taxa de seca sobre o cenário do Módulo 5.</p>
      </div>
    </section>
  );


  /* ---------------- Módulo Recebimento & Bipagem ---------------- */
  const [form, setForm] = useState({ nome: '', destino: 'Coari', recebedor: '', peso: '', comprimento: '', largura: '', altura: '', tipo: 'caixa' as Carga['tipo'] });
  const [ultimaEtiqueta, setUltimaEtiqueta] = useState<Carga | null>(null);
  const [codigoBipado, setCodigoBipado] = useState('');
  const [avisoBip, setAvisoBip] = useState('');
  const cubagemForm = (Number(form.comprimento) || 0) * (Number(form.largura) || 0) * (Number(form.altura) || 0);
  const previaFrete = Math.max((Number(form.peso) || 0) * FRETE_KG[form.destino], cubagemForm * FRETE_M3[form.destino]);

  const codigoBarras = (codigo: string) => (
    <div className="barcode" aria-label={`Código de barras ${codigo}`}>
      {codigo.split('').flatMap((ch, i) => {
        const n = ch.charCodeAt(0);
        return [0, 1, 2].map((k) => (
          <i key={i + '-' + k} style={{ width: ((n >> k) % 3) + 1, opacity: (n + k) % 4 === 0 ? 0.15 : 1 }} />
        ));
      })}
    </div>
  );

  function registrarRecebimento() {
    if (!papel.podeEditar.includes('recebimento')) return;
    if (!form.nome.trim() || !(Number(form.peso) > 0)) { setAvisoBip('⚠️ Informe ao menos a mercadoria e o peso para gerar a etiqueta.'); return; }
    const numero = 1000 + S.cargas.length + 1;
    const nova: Carga = {
      id: 'NG-' + numero,
      nome: form.nome.trim(),
      destino: form.destino,
      recebedor: form.recebedor.trim() || 'Retirada no porto — ' + form.destino,
      peso: Number(form.peso),
      m3: Math.max(Math.round(cubagemForm * 100) / 100, 0.01),
      tipo: form.tipo,
      zona: null,
      status: 'porto',
    };
    setS((s) => ({ ...s, cargas: [...s.cargas, nova] }));
    setUltimaEtiqueta(nova);
    setAvisoBip(`✅ Etiqueta ${nova.id} gerada e volume mapeado para ${nova.destino}. Cole no volume e bipe na entrada e na saída.`);
    setForm({ ...form, nome: '', recebedor: '', peso: '', comprimento: '', largura: '', altura: '' });
  }

  function bipar() {
    const codigo = codigoBipado.trim().toUpperCase();
    const c = S.cargas.find((x) => x.id === codigo);
    if (!c) { setAvisoBip(`❌ Código ${codigo || '(vazio)'} não encontrado. Confira a etiqueta e bipe de novo.`); return; }
    if (c.status === 'porto') {
      setS((s) => ({ ...s, cargas: s.cargas.map((x) => x.id === c.id ? { ...x, status: 'embarcado' as const, zona: x.zona ?? 'meio-bb' } : x) }));
      setAvisoBip(`🔊 BIP! ${c.id} — ${c.nome} EMBARCADO para ${c.destino}. Recebedor: ${c.recebedor ?? '—'}.`);
    } else if (c.status === 'embarcado') {
      setS((s) => ({ ...s, cargas: s.cargas.map((x) => x.id === c.id ? { ...x, status: 'entregue' as const } : x) }));
      setAvisoBip(`🔊 BIP! ${c.id} — ${c.nome} ENTREGUE em ${c.destino} para ${c.recebedor ?? 'recebedor'}. Canhoto registrado, faturamento liberado.`);
    } else {
      setAvisoBip(`ℹ️ ${c.id} já está como "${STATUS_LABEL[c.status]}". Nada foi alterado.`);
    }
    setCodigoBipado('');
  }

  const totaisDestino = DESTINOS.map((dest) => {
    const itens = S.cargas.filter((c) => c.destino === dest);
    const peso = itens.reduce((a, c) => a + c.peso, 0);
    const m3 = itens.reduce((a, c) => a + c.m3, 0);
    const valor = itens.reduce((a, c) => a + valorFreteCarga(c), 0);
    return { dest, qtd: itens.length, peso, m3, valor, porM3: m3 ? valor / m3 : 0, porTon: peso ? valor / (peso / 1000) : 0 };
  }).sort((a, b) => b.porM3 - a.porM3);

  const recebimento = (
    <section className="module active">
      <div className="mod-head">
        <h2>Recebimento, Etiquetagem & Bipagem</h2>
        <p>No ato do recebimento, o volume ganha <b>código e etiqueta</b> com destino, recebedor e valor calculado pelo <b>maior entre peso e cubagem</b>. Depois é só <b>bipar na entrada e na saída</b>: tudo fica mapeado em quantidade, peso, volume e reais.</p>
      </div>
      {notaConsultoria(
        'etiqueta com endereço e valor na entrada elimina carga "sem dono", cobrança no olho e discussão na entrega.',
        'base de dados por destino e cliente mostra o que é mais viável carregar e sustenta preço e contrato.')}
      {avisoBip && <div className="alert alert-ok" style={{ marginBottom: 16 }}><span>{avisoBip}</span></div>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(330px,1fr))', alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ fontSize: 16, marginBottom: 14 }}>🏷️ Receber mercadoria e gerar etiqueta</h3>
          <div className="form-grid">
            <label>Mercadoria<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Fardos de arroz 50kg" /></label>
            <label>Destino (endereçamento)
              <select value={form.destino} onChange={(e) => setForm({ ...form, destino: e.target.value })}>
                {DESTINOS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label>Quem vai receber<input value={form.recebedor} onChange={(e) => setForm({ ...form, recebedor: e.target.value })} placeholder="Nome / comércio do recebedor" /></label>
            <label>Tipo
              <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as Carga['tipo'] })}>
                <option value="caixa">Caixa</option><option value="fardo">Fardo</option>
                <option value="pesada">Pesada</option><option value="frágil">Frágil</option>
              </select>
            </label>
            <label>Peso (kg)<input type="number" min="0" value={form.peso} onChange={(e) => setForm({ ...form, peso: e.target.value })} placeholder="0" /></label>
            <label>Comprimento (m)<input type="number" min="0" step="0.01" value={form.comprimento} onChange={(e) => setForm({ ...form, comprimento: e.target.value })} placeholder="0,00" /></label>
            <label>Largura (m)<input type="number" min="0" step="0.01" value={form.largura} onChange={(e) => setForm({ ...form, largura: e.target.value })} placeholder="0,00" /></label>
            <label>Altura (m)<input type="number" min="0" step="0.01" value={form.altura} onChange={(e) => setForm({ ...form, altura: e.target.value })} placeholder="0,00" /></label>
          </div>
          <div className="vs" style={{ margin: '14px 0' }}>
            <span>Cubagem: <b>{fmtNum(cubagemForm, 2)} m³</b></span>
            <span>Valor do frete: <b>{fmtBRL(previaFrete)}</b></span>
          </div>
          <button className="btn btn-consultoria" style={{ width: '100%', padding: 14 }} onClick={registrarRecebimento}>
            Gerar código e etiqueta
          </button>
          <p className="hint">Valor pelo maior entre peso ({fmtBRL(FRETE_KG[form.destino])}/kg) e cubagem ({fmtBRL(FRETE_M3[form.destino])}/m³) para {form.destino} — precisão sem discussão.</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 style={{ fontSize: 16, marginBottom: 12 }}>🔊 Bipar entrada / saída</h3>
            <div style={{ display: 'flex', gap: 10 }}>
              <input className="scan-input" value={codigoBipado} placeholder="Bipe ou digite o código (ex.: NG-1006)"
                onChange={(e) => setCodigoBipado(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') bipar(); }} />
              <button className="btn btn-consultoria" onClick={bipar}>Bipar</button>
            </div>
            <p className="hint">Leitor de código de barras USB/Bluetooth funciona como teclado: bipe e o sistema avança o status sozinho — no porto vira <b>embarcado</b>, embarcado vira <b>entregue com canhoto</b>. Câmera do celular entra na fase seguinte.</p>
          </div>

          {ultimaEtiqueta && (
            <div className="card etiqueta">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ fontSize: 18 }}>{ultimaEtiqueta.destino.toUpperCase()}</b>
                <span className="dest" style={{ background: DEST_COR[ultimaEtiqueta.destino] }}>{ultimaEtiqueta.tipo}</span>
              </div>
              <div style={{ fontSize: 15, marginTop: 4 }}>{ultimaEtiqueta.nome}</div>
              <div className="kpi-sub">Recebedor: <b>{ultimaEtiqueta.recebedor}</b></div>
              <div className="kpi-sub">{fmtNum(ultimaEtiqueta.peso)} kg · {fmtNum(ultimaEtiqueta.m3, 2)} m³ · Frete <b>{fmtBRL(valorFreteCarga(ultimaEtiqueta))}</b></div>
              {codigoBarras(ultimaEtiqueta.id)}
              <div style={{ textAlign: 'center', fontFamily: 'ui-monospace,Consolas,monospace', fontWeight: 800, letterSpacing: 3 }}>{ultimaEtiqueta.id}</div>
              <button className="btn btn-ghost" style={{ width: '100%', marginTop: 12, color: 'var(--navy)', borderColor: 'var(--line)' }}
                onClick={() => window.print()}>🖨️ Imprimir etiqueta</button>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ fontSize: 16, marginBottom: 6 }}>🗺️ Tudo mapeado — balanço por destino e viabilidade</h3>
        <p className="hint" style={{ margin: '0 0 12px' }}>O que está sendo transportado, em quantidade, peso, volume e valor. Ordenado pelo que rende mais por m³ de porão — é assim que o dono enxerga o que é mais e menos viável levar.</p>
        <table>
          <thead><tr><th>Destino</th><th>Volumes</th><th>Peso</th><th>Cubagem</th><th>Valor do frete</th><th>R$/m³</th><th>R$/ton</th><th>Viabilidade</th></tr></thead>
          <tbody>
            {totaisDestino.map((t, i) => (
              <tr key={t.dest}>
                <td><span className="dest" style={{ background: DEST_COR[t.dest] }}>{t.dest}</span></td>
                <td>{t.qtd}</td><td>{fmtNum(t.peso)} kg</td><td>{fmtNum(t.m3, 1)} m³</td>
                <td><b>{fmtBRL(t.valor)}</b></td><td>{fmtBRL(t.porM3)}</td><td>{fmtBRL(t.porTon)}</td>
                <td>{i === 0 ? <span className="tag tag-ok">▲ Mais viável</span> : i === totaisDestino.length - 1 ? <span className="tag tag-warn">▼ Menos viável</span> : <span className="tag tag-ok">Viável</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="vs" style={{ marginTop: 12 }}>
          <span>Total mapeado: <b>{S.cargas.length} volumes · {fmtNum(S.cargas.reduce((a, c) => a + c.peso, 0))} kg · {fmtNum(S.cargas.reduce((a, c) => a + c.m3, 0), 1)} m³</b></span>
          <span>Valor em transporte: <b>{fmtBRL(S.cargas.reduce((a, c) => a + valorFreteCarga(c), 0))}</b></span>
        </div>
      </div>
    </section>
  );

  const telas: Record<string, React.ReactElement> = {
    painel, recebimento, estufagem, volumes, combustivel, seca, dre: dreMod,
  };

  return (
    <>
      <header>
        <div className="logo">
          <div className="logo-mark">🚢</div>
          <div>
            <h1>NavegaGestão AM</h1>
            <p>Torre de Controle &amp; Eficiência Fluvial</p>
          </div>
        </div>
        <div className="route-pill" data-tip="Rota de demonstração com dados fictícios">Manaus → Coari → Tefé → Tabatinga</div>
        <span className={modoOnline ? 'online-pill' : 'offline-pill'}
          data-tip={modoOnline ? 'Sincronizando com o Supabase' : 'Modo local: dados salvos neste aparelho'}>
          {modoOnline ? '🟢 Online (Supabase)' : '🟡 Modo local/offline'}
        </span>
        <div className="header-actions">
          <select className="role-select" value={S.papel} aria-label="Perfil de usuário"
            onChange={(e) => setS({ ...S, papel: e.target.value as Papel })}>
            {(Object.keys(PAPEIS) as Papel[]).map((p) => (
              <option key={p} value={p}>{PAPEIS[p].ico} {PAPEIS[p].nome}</option>
            ))}
          </select>
          <button className={`btn btn-consultoria ${S.consultoria ? 'on' : ''}`}
            onClick={() => setS({ ...S, consultoria: !S.consultoria })}
            data-tip="Destaca a economia de curto e longo prazo em cada tela">
            {S.consultoria ? '✅ Modo Consultoria Ativo' : '💡 Modo Consultoria (Mostrar Economia)'}
          </button>
          <button className="btn btn-ghost"
            onClick={() => {
              if (confirm('Resetar os dados de demonstração? Todas as alterações salvas neste navegador serão apagadas.')) {
                setS(seed()); setSelecionada(null);
              }
            }}
            data-tip="Apaga as alterações salvas e volta aos dados de demonstração">
            ↺ Resetar Dados de Demonstração
          </button>
        </div>
      </header>

      <div className="layout">
        <nav>
          {modulosVisiveis.map((m) => (
            <button key={m.id} className={moduloAtivo === m.id ? 'active' : ''}
              onClick={() => { setModulo(m.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              <span className="ico">{m.ico}</span><span className="lbl">{m.nome}</span>
            </button>
          ))}
          <div className="nav-foot">
            Perfil: {papel.ico} {papel.nome}<br />
            {modoOnline ? 'Dados sincronizados (Supabase).' : 'Dados salvos neste aparelho.'}
            <br /><br />NavegaGestão AM · MVP
          </div>
        </nav>
        <main>{telas[moduloAtivo]}</main>
      </div>
    </>
  );
}
