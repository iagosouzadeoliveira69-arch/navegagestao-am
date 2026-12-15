import { useEffect, useRef, useState } from 'react';
import {
  ETAPAS, LIMITE_DESEQUILIBRIO, PRODUTOS_PADRAO, STATUS_LABEL, ZONAS,
  avaliarEstufagem, calcDRE, capZonaM3, cargasAtivas, cenarioAtual, consumoLh, consumoReal, corDestino,
  cubagemTotal, destino, embarcadas, fmtBRL, fmtDataHora, fmtNum, horasViagem, lotacaoTrechos, nomesDestinos,
  FATOR_RIO, distanciaRetaKm, etaHoras, novoCodigo, pesoRealT, previsoes, sugerirZona, valorFreteCarga,
  type Canhoto, type Carga, type Estado, type TipoCarga,
} from '../lib/domain';
import { CanhotoModal, VerCanhoto } from './Canhoto';
import { Barra, Cabecalho, CampoNum, CodigoBarras, Modal, Nota, SoLeitura, agora, corFaixa, imprimir, type ModProps } from './comum';
import { Scanner, cameraDisponivel } from './Scanner';
import { M3_POR_KG_PADRAO, lerXmlNFe, type NotaFiscal } from '../lib/nfe';

/* ---------- Ações sobre volumes (com as permissões de cada papel) ---------- */
function useAcoes(p: ModProps) {
  const mexe = (id: string, fn: (c: Carga) => Carga) =>
    p.atualizar((s) => ({ ...s, cargas: s.cargas.map((c) => (c.id === id ? { ...fn(c), atualizadoEm: agora() } : c)) }));

  return {
    embarcar(c: Carga, zona?: string) {
      if (!p.pode('estufagem')) { p.avisar('Embarcar é com o conferente (estufagem). Seu perfil não posiciona carga no porão.', 'warn'); return false; }
      const z = zona ?? sugerirZona(p.S, c);
      if (!z) { p.avisar(`Sem espaço adequado no porão para ${c.id} (${fmtNum(c.m3, 1)} m³) sem quebrar a ordem LIFO. Libere espaço ou posicione à mão na estufagem.`, 'warn'); return false; }
      mexe(c.id, (x) => ({ ...x, zona: z, status: x.status === 'porto' ? 'embarcado' : x.status }));
      return z;
    },
    devolver(c: Carga) {
      if (!p.pode('estufagem')) return;
      if (c.status === 'entregue') return;
      mexe(c.id, (x) => ({ ...x, zona: null, status: x.status === 'embarcado' ? 'porto' : x.status }));
    },
    entregar(c: Carga, canhoto: Canhoto) {
      if (!p.pode('volumes')) return;
      // entregue sai do porão: libera peso e espaço
      mexe(c.id, (x) => ({ ...x, status: 'entregue', zona: null, canhoto }));
    },
    ocorrencia(c: Carga, texto: string) {
      if (!p.pode('volumes')) return;
      mexe(c.id, (x) => ({ ...x, status: 'ocorrencia', statusAntes: x.status === 'ocorrencia' ? x.statusAntes : x.status, ocorrencia: texto }));
    },
    resolver(c: Carga) {
      if (!p.pode('volumes')) return;
      mexe(c.id, (x) => ({ ...x, status: x.statusAntes ?? (x.zona ? 'embarcado' : 'porto'), statusAntes: undefined, ocorrencia: undefined }));
    },
    desfazerEntrega(c: Carga) {
      if (!p.pode('volumes')) return;
      mexe(c.id, (x) => ({ ...x, status: 'porto', canhoto: undefined }));
    },
    remover(c: Carga) {
      if (!p.pode('recebimento') || c.status !== 'porto') return;
      mexe(c.id, (x) => ({ ...x, removido: true }));
    },
  };
}

function OcorrenciaModal({ carga, aoSalvar, aoFechar }: { carga: Carga; aoSalvar: (t: string) => void; aoFechar: () => void }) {
  const [t, setT] = useState(carga.ocorrencia ?? '');
  const tipos = ['Avaria (volume danificado)', 'Extravio (volume não encontrado)', 'Recusado pelo recebedor', 'Recebedor ausente', 'Falta de documento'];
  return (
    <Modal titulo={`Ocorrência — ${carga.id}`} aoFechar={aoFechar}>
      <p className="hint" style={{ marginTop: 0 }}><b>{carga.nome}</b> · {carga.destino}</p>
      <div className="chips">{tipos.map((x) => <button key={x} className={t === x ? 'on' : ''} onClick={() => setT(x)}>{x}</button>)}</div>
      <div className="form-grid"><label>Descrição<input value={t} onChange={(e) => setT(e.target.value)} placeholder="O que aconteceu?" /></label></div>
      <button className="btn btn-primario" style={{ width: '100%', marginTop: 12 }} disabled={!t.trim()} onClick={() => aoSalvar(t.trim())}>Registrar ocorrência</button>
    </Modal>
  );
}

export function Etiqueta({ S, c }: { S: Estado; c: Carga }) {
  return (
    <div className="card etiqueta">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 20 }}>{c.destino.toUpperCase()}</b>
        <span className="dest" style={{ background: corDestino(S, c.destino) }}>{c.tipo}</span>
      </div>
      <div style={{ fontSize: 15, marginTop: 4 }}>{c.quantidade && c.quantidade > 1 ? <b>{fmtNum(c.quantidade)}× </b> : null}{c.nome}</div>
      {c.notaFiscal && <div className="kpi-sub">NF: {c.notaFiscal}</div>}
      <div className="kpi-sub">Para: <b>{c.recebedor}</b>{c.telefone ? ` · ${c.telefone}` : ''}</div>
      {c.remetente && <div className="kpi-sub">De: {c.remetente}</div>}
      <div className="kpi-sub">{fmtNum(c.peso)} kg · {fmtNum(c.m3, 2)} m³ · Frete <b>{fmtBRL(valorFreteCarga(S, c))}</b></div>
      <CodigoBarras codigo={c.id} />
      <div className="etq-codigo">{c.id}</div>
      <div className="kpi-sub" style={{ textAlign: 'center' }}>{S.config.empresa} · {S.config.embarcacao} · rastreie pelo código</div>
    </div>
  );
}

/* ---------- Mapa fluvial da rota (esquemático, funciona offline) ---------- */
const ROTA_SOLIMOES: { nome: string; lat: number; lon: number }[] = [
  { nome: 'Manaus', lat: -3.12, lon: -60.02 },
  { nome: 'Anamã', lat: -3.58, lon: -61.40 },
  { nome: 'Anori', lat: -3.74, lon: -61.66 },
  { nome: 'Codajás', lat: -3.83, lon: -62.06 },
  { nome: 'Coari', lat: -4.08, lon: -63.14 },
  { nome: 'Tefé', lat: -3.35, lon: -64.71 },
  { nome: 'Alvarães', lat: -3.22, lon: -64.80 },
  { nome: 'Uarini', lat: -2.98, lon: -65.17 },
  { nome: 'Fonte Boa', lat: -2.51, lon: -66.09 },
  { nome: 'Jutaí', lat: -2.75, lon: -66.77 },
  { nome: 'Tonantins', lat: -2.87, lon: -67.79 },
  { nome: 'Santo Antônio do Içá', lat: -3.10, lon: -67.94 },
  { nome: 'São Paulo de Olivença', lat: -3.45, lon: -68.74 },
  { nome: 'Amaturá', lat: -3.37, lon: -68.20 },
  { nome: 'Benjamin Constant', lat: -4.38, lon: -70.03 },
  { nome: 'Tabatinga', lat: -4.23, lon: -69.94 },
];

function MapaFluvial({ pos, vel }: { pos: { lat: number; lon: number } | null; vel: number }) {
  const W = 720, H = 300, M = 46;
  const lons = ROTA_SOLIMOES.map((p) => p.lon), lats = ROTA_SOLIMOES.map((p) => p.lat);
  const minLon = Math.min(...lons) - .4, maxLon = Math.max(...lons) + .4;
  const minLat = Math.min(...lats) - .35, maxLat = Math.max(...lats) + .35;
  const X = (lon: number) => M + ((lon - minLon) / (maxLon - minLon)) * (W - 2 * M);
  const Y = (lat: number) => H - M - ((lat - minLat) / (maxLat - minLat)) * (H - 2 * M);
  const caminho = ROTA_SOLIMOES.map((p, i) => `${i ? 'L' : 'M'}${X(p.lon).toFixed(1)},${Y(p.lat).toFixed(1)}`).join(' ');
  const barco = pos ?? ROTA_SOLIMOES[0];
  // próximo porto à frente (subindo o rio = longitude menor)
  const proximos = ROTA_SOLIMOES.filter((p) => p.lon < barco.lon - .02);
  const proximo = proximos[proximos.length - 1];
  const distProximo = proximo ? distanciaRetaKm(barco.lat, barco.lon, proximo.lat, proximo.lon) * FATOR_RIO : null;
  const etaProximo = distProximo != null ? etaHoras(distProximo, vel) : null;
  return (
    <div style={{ margin: '10px 0 14px' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', background: 'linear-gradient(180deg,#0d2b45,#123a5c)', borderRadius: 14 }} role="img" aria-label="Mapa fluvial Manaus a Tabatinga">
        <path d={caminho} fill="none" stroke="#38bdf8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity=".55" />
        <path d={caminho} fill="none" stroke="#bae6fd" strokeWidth="2" strokeDasharray="7 6" strokeLinecap="round" />
        {ROTA_SOLIMOES.map((p) => (
          <g key={p.nome}>
            <circle cx={X(p.lon)} cy={Y(p.lat)} r={p.nome === 'Manaus' || p.nome === 'Benjamin Constant' || p.nome === 'Tabatinga' ? 6 : 4}
              fill={proximo?.nome === p.nome ? '#f59e0b' : '#fff'} stroke="#0a1f33" strokeWidth="2" />
            <text x={X(p.lon)} y={Y(p.lat) - 11} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#eaf2f9">{p.nome}</text>
          </g>
        ))}
        <g transform={`translate(${X(barco.lon)},${Y(barco.lat)})`}>
          <circle r="17" fill="rgba(245,158,11,.28)" />
          <text textAnchor="middle" dominantBaseline="central" fontSize="21">🚢</text>
        </g>
        <text x={X(barco.lon)} y={Y(barco.lat) + 30} textAnchor="middle" fontSize="13" fontWeight="800" fill="#fbbf24">
          {fmtNum(vel, 1)} km/h · subindo o Solimões
        </text>
      </svg>
      <p className="hint" style={{ marginTop: 8 }}>
        {pos ? 'Posição pelo GPS do aparelho.' : 'Sem GPS ainda: mostrando a saída de Manaus. Permita a localização para ver a posição real.'}
        {proximo && etaProximo != null && <> Próximo porto: <b>{proximo.nome}</b>, a ~{fmtNum(distProximo!)} km — chegada em ~{fmtNum(etaProximo, 1)} h neste ritmo.</>}
      </p>
    </div>
  );
}

/* ---------- Velocidade GPS e previsão de chegada ---------- */
function VelocidadeGps({ S }: { S: Estado }) {
  const [vel, setVel] = useState<number | null>(null);
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [erro, setErro] = useState('');
  const [manual, setManual] = useState(16);
  const ultima = useRef<{ lat: number; lon: number; t: number } | null>(null);

  useEffect(() => {
    if (!('geolocation' in navigator)) { setErro('GPS não disponível neste aparelho — use a velocidade manual.'); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const { latitude: lat, longitude: lon, speed } = p.coords;
        setPos({ lat, lon }); setErro('');
        if (speed != null && speed >= 0) setVel(speed * 3.6);
        else if (ultima.current) {
          const dt = (p.timestamp - ultima.current.t) / 3600000;
          if (dt > 0.002) setVel(distanciaRetaKm(ultima.current.lat, ultima.current.lon, lat, lon) / dt);
        }
        ultima.current = { lat, lon, t: p.timestamp };
      },
      () => setErro('Permita a localização para medir a velocidade pelo GPS — ou use a velocidade manual abaixo.'),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const [registro, setRegistro] = useState<{ porto: string; tipo: string; quando: string }[]>(() => {
    try { return JSON.parse(localStorage.getItem('ng-portos') || '[]'); } catch { return []; }
  });
  const [alerta, setAlerta] = useState('');
  const avisados = useRef<Set<string>>(new Set(registro.map((r) => r.porto + r.tipo)));

  useEffect(() => {
    if (!pos) return;
    for (const p of ROTA_SOLIMOES.slice(1)) {
      const dist = distanciaRetaKm(pos.lat, pos.lon, p.lat, p.lon) * FATOR_RIO;
      const registrar = (tipo: string, msg: string) => {
        const chave = p.nome + tipo;
        if (avisados.current.has(chave)) return;
        avisados.current.add(chave);
        const item = { porto: p.nome, tipo, quando: new Date().toLocaleString('pt-BR') };
        setRegistro((r) => { const novo = [...r, item]; localStorage.setItem('ng-portos', JSON.stringify(novo)); return novo; });
        setAlerta(msg);
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* sem vibração */ }
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('NavegaGestão AM', { body: msg }); } catch { /* notificação indisponível */ }
        }
      };
      if (dist <= 15 && dist > 3) registrar('aproximando', `⚓ Aproximando de ${p.nome} — faltam ~${Math.round(dist)} km.`);
      if (dist <= 3) registrar('atracou/passou', `⚓ ${p.nome}: embarcação no porto (atracou ou passou em frente).`);
    }
  }, [pos]);

  const ativarNotificacoes = async () => {
    if ('Notification' in window) {
      const r = await Notification.requestPermission();
      setAlerta(r === 'granted' ? '🔔 Notificações ativadas: você será avisado ao aproximar de cada porto.' : 'Notificações não permitidas — os avisos aparecem aqui no app e com vibração.');
    } else setAlerta('Este aparelho não suporta notificação do navegador — os avisos aparecem aqui no app e com vibração.');
  };

  const v = vel != null && vel > 0.5 ? vel : manual;
  const usandoGps = vel != null && vel > 0.5;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3 className="card-t">🧭 Velocidade e previsão de chegada</h3>
      <div className="vs" style={{ alignItems: 'center' }}>
        <span style={{ fontSize: 30, fontWeight: 800, color: 'var(--navy)' }}>{fmtNum(v, 1)} km/h</span>
        <span>{usandoGps ? '📡 medido pelo GPS do aparelho' : 'velocidade manual (ajuste abaixo)'}</span>
      </div>
      {erro && <p className="hint">{erro}</p>}
      <div className="slider-row">
        <label>Velocidade manual <output>{fmtNum(manual)} km/h</output></label>
        <input type="range" min={5} max={30} step={0.5} value={manual} onChange={(e) => setManual(Number(e.target.value))} />
      </div>
      <MapaFluvial pos={pos} vel={v} />
      {alerta && <div className="alert alert-ok" style={{ marginBottom: 10 }}>{alerta}</div>}
      <div className="vs" style={{ marginBottom: 10 }}>
        <button className="btn btn-primario" onClick={ativarNotificacoes}>🔔 Ativar aviso de porto no celular</button>
        <span className="hint">Avisa a ~15 km de cada município e registra a passagem/atracagem com horário.</span>
      </div>
      {registro.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <h4 style={{ margin: '4px 0 8px', color: 'var(--navy)' }}>⚓ Portos da jornada ({registro.filter((r) => r.tipo === 'atracou/passou').length} passados/atracados)</h4>
          {registro.map((r, i) => (
            <div key={i} className="vs" style={{ padding: '4px 0', borderBottom: '1px dashed #e3ebf3' }}>
              <span>{r.tipo === 'aproximando' ? '🟠' : '🟢'} <b>{r.porto}</b> — {r.tipo}</span><span className="hint">{r.quando}</span>
            </div>
          ))}
        </div>
      )}
      <div className="tabela-rolagem">
        <table>
          <thead><tr><th>Destino</th><th>Distância restante*</th><th>Tempo estimado</th><th>Chegada prevista</th></tr></thead>
          <tbody>
            {S.config.destinos.map((d) => {
              const dist = pos && d.lat != null && d.lon != null
                ? distanciaRetaKm(pos.lat, pos.lon, d.lat, d.lon) * FATOR_RIO
                : (d.distanciaKm ?? 0);
              const h = etaHoras(dist, v);
              const chegada = h != null ? new Date(Date.now() + h * 3600000) : null;
              return (
                <tr key={d.nome}>
                  <td><b>{d.nome}</b></td>
                  <td>{fmtNum(dist)} km</td>
                  <td>{h != null ? `${fmtNum(h, 1)} h` : '—'}</td>
                  <td>{chegada ? chegada.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">*Estimativa: distância em linha reta × {String(FATOR_RIO).replace('.', ',')} (sinuosidade do rio), sem contar paradas. Com GPS ativo, a distância restante é calculada da posição atual do aparelho.</p>
    </div>
  );
}

/* ================= Painel ================= */
export function Painel(p: ModProps) {
  const { S } = p;
  const cen = cenarioAtual(S);
  const dre = calcDRE(S);
  const occ = (cubagemTotal(S) / S.config.capM3) * 100;
  const real = consumoReal(S);
  const lh = real.lh ?? consumoLh(S.config, S.combustivel.sentido, pesoRealT(S), S.combustivel.rpm);
  const av = avaliarEstufagem(S);
  const lot = lotacaoTrechos(S);
  const maxLot = Math.max(0, ...lot.map((t) => t.qtd));
  const prev = previsoes(S);
  const noPorto = cargasAtivas(S).filter((c) => c.status === 'porto').length;
  const ocorr = cargasAtivas(S).filter((c) => c.status === 'ocorrencia').length;
  const pode = p.pode('painel');
  const m = S.config.metas;

  const kpis = [
    { label: 'Ocupação do porão', value: fmtNum(occ) + '%', sub: `${fmtNum(cubagemTotal(S), 1)} m³ de ${S.config.capM3} m³`, pct: occ, cor: corFaixa(occ >= m.ocupacao, occ >= m.ocupacao * 0.65), orcado: m.ocupacao + '%', tag: occ >= m.ocupacao ? ['tag-ok', 'Na meta'] : ['tag-warn', 'Abaixo da meta'] },
    { label: real.lh ? 'Consumo real' : 'Consumo estimado', value: fmtNum(lh) + ' L/h', sub: real.lh ? `${fmtNum(real.litros!)} L em ${fmtNum(real.horas!, 1)} h de horímetro` : `pelo peso real (${fmtNum(pesoRealT(S), 1)} t) e ${fmtNum(S.combustivel.rpm)} RPM`, pct: (lh / 160) * 100, cor: corFaixa(lh <= m.lh, lh <= m.lh * 1.3), orcado: m.lh + ' L/h', tag: lh <= m.lh ? ['tag-ok', 'Econômico'] : ['tag-bad', 'Acima da meta'] },
    { label: 'Lucro da viagem', value: fmtBRL(dre.lucro), sub: `Margem de ${fmtNum(dre.margem, 1)}% sobre ${fmtBRL(dre.receita)}`, pct: Math.max(dre.margem * 3, 0), cor: dre.lucro >= 0 ? 'var(--emerald)' : 'var(--coral)', orcado: fmtBRL(m.lucro), tag: dre.lucro >= m.lucro ? ['tag-ok', 'Na meta'] : dre.lucro >= 0 ? ['tag-warn', 'Abaixo da meta'] : ['tag-bad', 'Prejuízo'] },
    { label: 'Nível do rio', value: fmtNum(S.reguaHoje ?? cen.regua, 1) + ' m', sub: `${cen.nome} · calado máx. ${cen.limiteT} t${S.reguaHoje == null ? ' · régua de referência' : ' · medido hoje'}`, pct: ((S.reguaHoje ?? cen.regua) / 30) * 100, cor: S.cenario === 'cheia' ? 'var(--emerald)' : S.cenario === 'vazante' ? '#f59e0b' : 'var(--coral)', orcado: `≥ ${S.config.limiarRegua.cheia} m`, tag: S.cenario === 'cheia' ? ['tag-ok', 'Navegação plena'] : S.cenario === 'vazante' ? ['tag-warn', 'Atenção'] : ['tag-bad', 'Seca crítica'] },
  ];

  return (
    <section className="module active">
      <Cabecalho titulo={`Painel — ${S.viagemNome}`}>
        {S.config.embarcacao} · {[S.config.origem, ...nomesDestinos(S)].join(' → ')}. Você está como <b>{p.papel === 'dono' ? 'Dono' : p.papel}</b>.
      </Cabecalho>
      <Nota curto="ver ocupação e margem antes de soltar as amarras evita sair com porão vazio ou frete mal cobrado." longo="o histórico por rota e estação mostra onde subir o frete e onde a linha perde dinheiro." />
      <VelocidadeGps S={S} />

      {(av.viol.length > 0 || av.pesoT > av.limT || ocorr > 0 || noPorto > 0) && (
        <div className="pendencias">
          {av.viol.length > 0 && <button className="alert alert-bad" onClick={() => p.irPara('estufagem')}>🚨 {av.viol.length} problema(s) de ordem LIFO na estufagem →</button>}
          {av.pesoT > av.limT && <button className="alert alert-bad" onClick={() => p.irPara('estufagem')}>⛔ Peso acima do calado do cenário ({fmtNum(av.pesoT, 1)} t × {av.limT} t) →</button>}
          {ocorr > 0 && <button className="alert alert-warn" onClick={() => p.irPara('volumes')}>⚠️ {ocorr} volume(s) com ocorrência →</button>}
          {noPorto > 0 && <button className="alert alert-warn" onClick={() => p.irPara(p.pode('estufagem') ? 'estufagem' : 'volumes')}>⏳ {noPorto} volume(s) ainda no porto →</button>}
        </div>
      )}

      <div className="grid grid-kpi">
        {kpis.map((k) => (
          <div className="card" key={k.label}>
            <div className="kpi-label">{k.label}<span className={`tag ${k.tag[0]}`}>{k.tag[1]}</span></div>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
            <Barra pct={k.pct} cor={k.cor} />
            <div className="vs"><span>Meta <b>{k.orcado}</b></span><span>Agora <b>{k.value}</b></span></div>
          </div>
        ))}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', marginTop: 16 }}>
        <div className="card">
          <h3 className="card-t">🕒 Saída e previsão de chegada</h3>
          <div className="form-grid">
            <label>Nome da viagem<input value={S.viagemNome} disabled={!pode} onChange={(e) => p.atualizar((s) => ({ ...s, viagemNome: e.target.value }))} /></label>
            <label>Saída de {S.config.origem}<input type="datetime-local" value={S.saida ?? ''} disabled={!pode} onChange={(e) => p.atualizar((s) => ({ ...s, saida: e.target.value || null }))} /></label>
          </div>
          {prev.length ? (
            <table style={{ marginTop: 10 }}>
              <tbody>{prev.map((x) => (
                <tr key={x.destino}><td><span className="dest" style={{ background: corDestino(S, x.destino) }}>{x.destino}</span></td><td>{fmtNum(x.horas)} h</td><td><b>{fmtDataHora(x.chegada)}</b></td></tr>
              ))}</tbody>
            </table>
          ) : <p className="hint">Informe a data de saída para calcular a chegada em cada porto.</p>}
          <p className="hint">Tempos de subida das Configurações. Descida ≈ {fmtNum(S.config.horasDescendoFator * 100)}% ({fmtNum(horasViagem(S, 'descendo'))} h até o fim).</p>
        </div>
        <div className="card">
          <h3 className="card-t">🎟️ Passageiros por trecho</h3>
          {lot.map((t) => (
            <div key={t.de} style={{ marginBottom: 8 }}>
              <div className="vs"><span>{t.de} → {t.para}</span><span><b>{t.qtd}</b> / {t.cap} · {t.livres} vagas</span></div>
              <Barra pct={(t.qtd / t.cap) * 100} cor={corFaixa(t.qtd < t.cap * 0.9, t.qtd <= t.cap)} />
            </div>
          ))}
          <p className="hint">Pico de {maxLot} pessoas a bordo. Capacidade nas Configurações.</p>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">Etapas da viagem</h3>
        <p className="hint" style={{ margin: '0 0 8px' }}>{pode ? 'Toque em uma etapa para marcar onde a embarcação está agora.' : 'Etapa atual da viagem.'}</p>
        <div className="timeline">
          {ETAPAS.map((e, i) => (
            <button key={e.nome} disabled={!pode}
              className={`tl-step ${i < S.etapa ? 'done' : i === S.etapa ? 'current' : ''}`}
              onClick={() => p.atualizar((s) => ({ ...s, etapa: i }))}>
              <div className="tl-dot">{i < S.etapa ? '✓' : e.ico}</div>
              <div className="tl-name">{e.nome}</div>
              <div className="tl-desc">{e.desc}</div>
            </button>
          ))}
        </div>
        {S.etapa === 4 && p.pode('historico') && (
          <button className="btn btn-primario" style={{ marginTop: 12 }} onClick={() => p.irPara('historico')}>💰 Ir para o fechamento da viagem</button>
        )}
      </div>
    </section>
  );
}

/* ================= Recebimento & bipagem ================= */
export function Recebimento(p: ModProps) {
  const { S } = p;
  const acoes = useAcoes(p);
  const pode = p.pode('recebimento');
  const dests = nomesDestinos(S);
  const vazio = { nome: '', destino: dests[0] ?? '', recebedor: '', telefone: '', remetente: '', peso: null as number | null, comprimento: null as number | null, largura: null as number | null, altura: null as number | null, m3Direto: null as number | null, tipo: 'caixa' as TipoCarga };
  const [form, setForm] = useState(vazio);
  const [etiqueta, setEtiqueta] = useState<Carga | null>(null);
  const [codigo, setCodigo] = useState('');
  const [aviso, setAviso] = useState<{ t: string; tipo: 'ok' | 'bad' | 'warn' } | null>(null);
  const [camera, setCamera] = useState(false);
  const [entregando, setEntregando] = useState<Carga | null>(null);
  const [modo, setModo] = useState<'volume' | 'lote'>('volume');
  const [lote, setLote] = useState({ produto: PRODUTOS_PADRAO[0].id, quantidade: null as number | null, notaFiscal: '', pesoUn: null as number | null, m3Un: null as number | null });
  const prod = PRODUTOS_PADRAO.find((x) => x.id === lote.produto) ?? PRODUTOS_PADRAO[0];
  const qtdLote = lote.quantidade ?? 0;
  const pesoLote = qtdLote * (prod.id === 'outro' ? (lote.pesoUn ?? 0) : prod.pesoKg);
  const m3Lote = qtdLote * (prod.id === 'outro' ? (lote.m3Un ?? 0) : prod.m3);
  const previaLote = valorFreteCarga(S, { peso: pesoLote, m3: m3Lote, destino: form.destino });

  const [nota, setNota] = useState<NotaFiscal | null>(null);

  async function aoEscolherXml(e: React.ChangeEvent<HTMLInputElement>) {
    const arq = e.target.files?.[0];
    e.target.value = '';
    if (!arq) return;
    try {
      const nf = lerXmlNFe(await arq.text());
      setNota(nf);
      setLote({ ...lote, notaFiscal: nf.numero ? `NF ${nf.numero}` : nf.chave });
      setForm({ ...form, remetente: nf.emitente || form.remetente, recebedor: nf.destinatario || form.recebedor });
      setAviso({ t: `Nota ${nf.numero || ''} lida: ${nf.itens.length} item(ns) de ${nf.emitente} para ${nf.destinatario}${nf.municipioDestino ? ` (${nf.municipioDestino})` : ''}. Confira o destino e confirme para criar os lotes.`, tipo: 'ok' });
    } catch (err) {
      setNota(null);
      setAviso({ t: err instanceof Error ? err.message : 'Não consegui ler este XML.', tipo: 'bad' });
    }
  }

  function confirmarNota() {
    if (!pode || !nota) return;
    const novas: Carga[] = nota.itens.map((i) => {
      const padrao = PRODUTOS_PADRAO.find((x) => x.id !== 'outro' && i.nome.toLowerCase().includes(x.nome.split(' ')[1]?.toLowerCase() ?? ''));
      const peso = i.pesoKg > 0 ? i.pesoKg : Math.round(i.quantidade * (padrao?.pesoKg ?? 0));
      const m3 = padrao ? Math.round(i.quantidade * padrao.m3 * 100) / 100 : Math.round(peso * M3_POR_KG_PADRAO * 100) / 100;
      return {
        id: novoCodigo('NG'),
        nome: i.nome,
        destino: form.destino,
        recebedor: nota.destinatario || form.recebedor.trim() || `Retirada no porto — ${form.destino}`,
        remetente: nota.emitente || undefined,
        peso: Math.max(peso, 1),
        m3: Math.max(m3, 0.01),
        tipo: padrao?.tipo ?? 'caixa',
        zona: null,
        status: 'porto' as const,
        quantidade: i.quantidade,
        notaFiscal: nota.numero ? `NF ${nota.numero}` : nota.chave,
        criadoEm: agora(),
        atualizadoEm: agora(),
      };
    });
    p.atualizar((s) => ({ ...s, cargas: [...s.cargas, ...novas] }));
    setEtiqueta(novas[0] ?? null);
    setAviso({ t: `${novas.length} lote(s) criados da nota ${nota.numero || ''} para ${form.destino}. Imprima as etiquetas em Volumes & Entregas e bipe cada lote no embarque.`, tipo: 'ok' });
    setNota(null);
  }

  function registrarLote() {
    if (!pode) return;
    if (!(qtdLote > 0)) { setAviso({ t: 'Informe a quantidade do lote (ex.: 400 sacas).', tipo: 'bad' }); return; }
    if (!(pesoLote > 0) || !(m3Lote > 0)) { setAviso({ t: 'Peso e cubagem do lote precisam ser maiores que zero — confira o produto e a quantidade.', tipo: 'bad' }); return; }
    const nova: Carga = {
      id: novoCodigo('NG'),
      nome: prod.id === 'outro' ? (form.nome.trim() || 'Lote') : prod.nome,
      destino: form.destino,
      recebedor: form.recebedor.trim() || `Retirada no porto — ${form.destino}`,
      telefone: form.telefone.trim() || undefined,
      remetente: form.remetente.trim() || undefined,
      peso: Math.round(pesoLote),
      m3: Math.round(m3Lote * 100) / 100,
      tipo: prod.tipo,
      zona: null,
      status: 'porto',
      quantidade: qtdLote,
      notaFiscal: lote.notaFiscal.trim() || undefined,
      criadoEm: agora(),
      atualizadoEm: agora(),
    };
    p.atualizar((s) => ({ ...s, cargas: [...s.cargas, nova] }));
    setEtiqueta(nova);
    setAviso({ t: `Lote ${nova.id} registrado: ${fmtNum(qtdLote)} ${prod.unidade} para ${nova.destino} — ${fmtNum(nova.peso)} kg · ${fmtNum(nova.m3, 2)} m³ · frete ${fmtBRL(previaLote)}. Cole a etiqueta no monte/pallet e bipe uma vez no embarque.`, tipo: 'ok' });
    setLote({ ...lote, quantidade: null, notaFiscal: '' });
  }

  const cubagem = form.m3Direto ?? (form.comprimento ?? 0) * (form.largura ?? 0) * (form.altura ?? 0);
  const previa = valorFreteCarga(S, { peso: form.peso ?? 0, m3: cubagem, destino: form.destino });
  const d = destino(S, form.destino);

  function registrar() {
    if (!pode) return;
    if (!form.nome.trim() || !(form.peso && form.peso > 0)) { setAviso({ t: 'Informe ao menos a mercadoria e o peso para gerar a etiqueta.', tipo: 'bad' }); return; }
    if (!(cubagem > 0)) { setAviso({ t: 'Informe as medidas (ou a cubagem em m³). O frete é cobrado pelo maior entre peso e volume.', tipo: 'bad' }); return; }
    const nova: Carga = {
      id: novoCodigo('NG'),
      nome: form.nome.trim(),
      destino: form.destino,
      recebedor: form.recebedor.trim() || `Retirada no porto — ${form.destino}`,
      telefone: form.telefone.trim() || undefined,
      remetente: form.remetente.trim() || undefined,
      peso: form.peso,
      m3: Math.round(cubagem * 100) / 100,
      tipo: form.tipo,
      zona: null,
      status: 'porto',
      criadoEm: agora(),
      atualizadoEm: agora(),
    };
    p.atualizar((s) => ({ ...s, cargas: [...s.cargas, nova] }));
    setEtiqueta(nova);
    setAviso({ t: `Etiqueta ${nova.id} gerada para ${nova.destino}. Imprima, cole no volume e bipe no embarque.`, tipo: 'ok' });
    setForm({ ...vazio, destino: form.destino, remetente: form.remetente });
  }

  function bipar(lido: string) {
    const cod = lido.trim().toUpperCase();
    setCodigo('');
    setCamera(false);
    const c = cargasAtivas(S).find((x) => x.id.toUpperCase() === cod);
    if (!c) { setAviso({ t: `Código ${cod || '(vazio)'} não encontrado nesta viagem. Confira a etiqueta.`, tipo: 'bad' }); return; }
    if (c.status === 'porto') {
      const z = acoes.embarcar(c);
      if (z) {
        const zona = ZONAS.find((x) => x.id === z)!;
        setAviso({ t: `BIP! ${c.id} — ${c.nome} EMBARCADO para ${c.destino}. Guardar em: ${zona.nome} · ${zona.lado} (ordem LIFO).`, tipo: 'ok' });
      } else setAviso({ t: `${c.id} está no porto. O embarque é registrado pelo conferente na estufagem.`, tipo: 'warn' });
    } else if (c.status === 'embarcado') {
      if (!p.pode('volumes')) { setAviso({ t: 'Seu perfil não dá baixa de entrega.', tipo: 'warn' }); return; }
      setEntregando(c);
    } else {
      setAviso({ t: `${c.id} já está como "${STATUS_LABEL[c.status]}". Nada foi alterado.`, tipo: 'warn' });
    }
  }

  const porDestino = dests.map((dest) => {
    const itens = cargasAtivas(S).filter((c) => c.destino === dest);
    const peso = itens.reduce((a, c) => a + c.peso, 0);
    const m3 = itens.reduce((a, c) => a + c.m3, 0);
    const valor = itens.reduce((a, c) => a + valorFreteCarga(S, c), 0);
    return { dest, qtd: itens.length, peso, m3, valor, porM3: m3 ? valor / m3 : 0, porTon: peso ? valor / (peso / 1000) : 0 };
  });
  const comValor = porDestino.filter((x) => x.qtd > 0).sort((a, b) => b.porM3 - a.porM3);
  const recentes = [...cargasAtivas(S)].sort((a, b) => (b.criadoEm ?? 0) - (a.criadoEm ?? 0)).slice(0, 8);

  return (
    <section className="module active">
      <Cabecalho titulo="Recebimento, Etiqueta e Bipagem">
        O volume ganha <b>código e etiqueta</b> com destino, recebedor e frete pelo <b>maior entre peso e cubagem</b>. Depois é <b>bipar</b>: no porto vira embarcado (com a posição LIFO), a bordo abre o canhoto de entrega.
      </Cabecalho>
      <Nota curto="etiqueta com destino e valor na entrada acaba com carga sem dono e cobrança no olho." longo="o balanço por destino mostra o que rende mais por m³ de porão e sustenta preço e contrato." />
      <SoLeitura pode={pode} />
      {aviso && <div className={`alert alert-${aviso.tipo}`} style={{ marginBottom: 16 }}>{aviso.t}</div>}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(330px,1fr))', alignItems: 'start' }}>
        <div className="card">
          <h3 className="card-t">🏷️ Receber mercadoria</h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <button className={`btn ${modo === 'volume' ? 'btn-primario' : 'btn-linha'}`} style={{ flex: 1 }} onClick={() => setModo('volume')}>Volume único</button>
            <button className={`btn ${modo === 'lote' ? 'btn-primario' : 'btn-linha'}`} style={{ flex: 1 }} onClick={() => setModo('lote')}>Lote / Nota fiscal</button>
          </div>
          {modo === 'lote' && (
            <>
              <p className="hint" style={{ marginTop: 0 }}>Para material de construção e cargas repetidas: cadastra o <b>lote uma vez</b> (produto padrão × quantidade), gera <b>uma etiqueta</b> e bipa <b>uma vez</b> no embarque e na entrega — sem bipar saca por saca.</p>
              <label className="btn btn-linha" style={{ display: 'block', textAlign: 'center', marginBottom: 12, cursor: 'pointer' }}>
                📄 Importar XML da nota fiscal (itens entram automáticos)
                <input type="file" accept=".xml,text/xml" hidden disabled={!pode} onChange={aoEscolherXml} />
              </label>
              {nota && (
                <div className="card" style={{ marginBottom: 14, border: '1.5px dashed #123a5c' }}>
                  <b>NF {nota.numero}</b> · {nota.emitente} → {nota.destinatario}{nota.municipioDestino ? ` (${nota.municipioDestino})` : ''}
                  <div className="tabela-rolagem" style={{ marginTop: 8 }}>
                    <table>
                      <thead><tr><th>Item da nota</th><th>Qtd</th><th>Peso est.</th></tr></thead>
                      <tbody>{nota.itens.map((i, idx) => (
                        <tr key={idx}><td>{i.nome}</td><td>{fmtNum(i.quantidade)} {i.unidade}</td><td>{i.pesoKg ? `${fmtNum(i.pesoKg)} kg` : 'conferir'}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="form-grid" style={{ marginTop: 10 }}>
                    <label>Destino dos lotes
                      <select value={form.destino} disabled={!pode} onChange={(e) => setForm({ ...form, destino: e.target.value })}>
                        {dests.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    </label>
                  </div>
                  <button className="btn btn-primario" style={{ width: '100%', marginTop: 10 }} disabled={!pode} onClick={confirmarNota}>
                    Criar {nota.itens.length} lote(s) da nota
                  </button>
                  <p className="hint">Peso rateado pelo peso bruto da nota quando informado; cubagem pelo catálogo padrão ou estimada — confira na balança/trena.</p>
                </div>
              )}
              <div className="form-grid">
                <label className="cheio">Produto padrão
                  <select value={lote.produto} disabled={!pode} onChange={(e) => setLote({ ...lote, produto: e.target.value })}>
                    {PRODUTOS_PADRAO.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.id !== 'outro' ? ` — ${fmtNum(x.pesoKg)} kg · ${fmtNum(x.m3, 3)} m³/un` : ''}</option>)}
                  </select>
                </label>
                <label>Quantidade ({prod.unidade})<CampoNum valor={lote.quantidade} desabilitado={!pode} aoMudar={(v) => setLote({ ...lote, quantidade: v })} placeholder="Ex.: 400" /></label>
                <label>Nota fiscal (nº ou chave)<input value={lote.notaFiscal} disabled={!pode} onChange={(e) => setLote({ ...lote, notaFiscal: e.target.value })} placeholder="Bipe a DANFE ou digite" /></label>
                {prod.id === 'outro' && (
                  <>
                    <label>Peso por unidade (kg)<CampoNum valor={lote.pesoUn} desabilitado={!pode} aoMudar={(v) => setLote({ ...lote, pesoUn: v })} placeholder="0" /></label>
                    <label>Cubagem por unidade (m³)<CampoNum valor={lote.m3Un} passo={0.001} desabilitado={!pode} aoMudar={(v) => setLote({ ...lote, m3Un: v })} placeholder="0,000" /></label>
                  </>
                )}
                <label>Destino
                  <select value={form.destino} disabled={!pode} onChange={(e) => setForm({ ...form, destino: e.target.value })}>
                    {dests.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </label>
                <label>Quem vai receber<input value={form.recebedor} disabled={!pode} onChange={(e) => setForm({ ...form, recebedor: e.target.value })} placeholder="Nome / comércio" /></label>
                <label className="cheio">Remetente<input value={form.remetente} disabled={!pode} onChange={(e) => setForm({ ...form, remetente: e.target.value })} placeholder="Quem está enviando (opcional)" /></label>
              </div>
              <div className="vs" style={{ margin: '14px 0' }}>
                <span>Lote: <b>{fmtNum(pesoLote)} kg · {fmtNum(m3Lote, 2)} m³</b></span>
                <span>Frete: <b>{fmtBRL(previaLote)}</b></span>
              </div>
              <button className="btn btn-primario" style={{ width: '100%' }} disabled={!pode} onClick={registrarLote}>Gerar etiqueta do lote</button>
              {d && <p className="hint">Tabela para {d.nome}: {fmtBRL(d.freteKg)}/kg ou {fmtBRL(d.freteM3)}/m³ — vale o maior. Confira o peso total na balança de plataforma quando possível.</p>}
            </>
          )}
          {modo === 'volume' && (<>
          <div className="form-grid">
            <label className="cheio">Mercadoria<input value={form.nome} disabled={!pode} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Fardos de arroz 50kg" /></label>
            <label>Destino
              <select value={form.destino} disabled={!pode} onChange={(e) => setForm({ ...form, destino: e.target.value })}>
                {dests.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
            <label>Tipo
              <select value={form.tipo} disabled={!pode} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoCarga })}>
                <option value="caixa">Caixa</option><option value="fardo">Fardo</option>
                <option value="pesada">Pesada</option><option value="frágil">Frágil</option>
              </select>
            </label>
            <label>Quem vai receber<input value={form.recebedor} disabled={!pode} onChange={(e) => setForm({ ...form, recebedor: e.target.value })} placeholder="Nome / comércio" /></label>
            <label>Telefone do recebedor<input value={form.telefone} disabled={!pode} inputMode="tel" onChange={(e) => setForm({ ...form, telefone: e.target.value })} placeholder="(97) 9...." /></label>
            <label className="cheio">Remetente<input value={form.remetente} disabled={!pode} onChange={(e) => setForm({ ...form, remetente: e.target.value })} placeholder="Quem está enviando (opcional)" /></label>
            <label>Peso (kg)<CampoNum valor={form.peso} desabilitado={!pode} aoMudar={(v) => setForm({ ...form, peso: v })} placeholder="0" /></label>
            <label>Cubagem direta (m³)<CampoNum valor={form.m3Direto} passo={0.01} desabilitado={!pode} aoMudar={(v) => setForm({ ...form, m3Direto: v })} placeholder="ou use as medidas" /></label>
            <label>Comprimento (m)<CampoNum valor={form.comprimento} passo={0.01} desabilitado={!pode || form.m3Direto != null} aoMudar={(v) => setForm({ ...form, comprimento: v })} placeholder="0,00" /></label>
            <label>Largura (m)<CampoNum valor={form.largura} passo={0.01} desabilitado={!pode || form.m3Direto != null} aoMudar={(v) => setForm({ ...form, largura: v })} placeholder="0,00" /></label>
            <label>Altura (m)<CampoNum valor={form.altura} passo={0.01} desabilitado={!pode || form.m3Direto != null} aoMudar={(v) => setForm({ ...form, altura: v })} placeholder="0,00" /></label>
          </div>
          <div className="vs" style={{ margin: '14px 0' }}>
            <span>Cubagem: <b>{fmtNum(cubagem, 2)} m³</b></span>
            <span>Frete: <b>{fmtBRL(previa)}</b></span>
          </div>
          <button className="btn btn-primario" style={{ width: '100%' }} disabled={!pode} onClick={registrar}>Gerar código e etiqueta</button>
          {d && <p className="hint">Tabela para {d.nome}: {fmtBRL(d.freteKg)}/kg ou {fmtBRL(d.freteM3)}/m³ — vale o maior.</p>}
          </>)}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="card-t">🔊 Bipar embarque / entrega</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="scan-input" value={codigo} placeholder="Bipe ou digite o código"
                onChange={(e) => setCodigo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') bipar(codigo); }} />
              <button className="btn btn-primario" onClick={() => bipar(codigo)}>Bipar</button>
            </div>
            <button className="btn btn-linha" style={{ width: '100%', marginTop: 10 }} onClick={() => setCamera(true)}>
              📷 Ler com a câmera{cameraDisponivel() ? '' : ' (indisponível neste navegador)'}
            </button>
            <p className="hint">Leitor USB/Bluetooth funciona como teclado. No porto → <b>embarcado</b> com a posição sugerida; a bordo → <b>canhoto de entrega</b>.</p>
          </div>
          {etiqueta && (
            <>
              <Etiqueta S={S} c={etiqueta} />
              <button className="btn btn-linha" onClick={() => imprimir('etiqueta')}>🖨️ Imprimir etiqueta</button>
            </>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🧾 Últimos recebidos</h3>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Código</th><th>Mercadoria</th><th>Destino</th><th>Status</th><th></th></tr></thead>
            <tbody>{recentes.map((c) => (
              <tr key={c.id}>
                <td><span className="qr">{c.id}</span></td>
                <td>{c.nome}<br /><span className="hint">{fmtNum(c.peso)} kg · {fmtNum(c.m3, 2)} m³ · {fmtBRL(valorFreteCarga(S, c))}</span></td>
                <td><span className="dest" style={{ background: corDestino(S, c.destino) }}>{c.destino}</span></td>
                <td>{STATUS_LABEL[c.status]}</td>
                <td className="acoes">
                  <button className="mini" onClick={() => setEtiqueta(c)}>🏷️ Etiqueta</button>
                  {pode && c.status === 'porto' && <button className="mini perigo" onClick={() => { if (confirm(`Cancelar o recebimento de ${c.id}?`)) acoes.remover(c); }}>Cancelar</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🗺️ Balanço por destino e viabilidade</h3>
        <p className="hint" style={{ margin: '0 0 12px' }}>Tudo o que foi recebido nesta viagem, ordenado pelo que rende mais por m³ de porão.</p>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Destino</th><th>Volumes</th><th>Peso</th><th>Cubagem</th><th>Frete</th><th>R$/m³</th><th>R$/ton</th><th></th></tr></thead>
            <tbody>
              {comValor.map((t, i) => (
                <tr key={t.dest}>
                  <td><span className="dest" style={{ background: corDestino(S, t.dest) }}>{t.dest}</span></td>
                  <td>{t.qtd}</td><td>{fmtNum(t.peso)} kg</td><td>{fmtNum(t.m3, 1)} m³</td>
                  <td><b>{fmtBRL(t.valor)}</b></td><td>{fmtBRL(t.porM3)}</td><td>{fmtBRL(t.porTon)}</td>
                  <td>{comValor.length > 1 && i === 0 ? <span className="tag tag-ok">▲ Rende mais</span> : comValor.length > 1 && i === comValor.length - 1 ? <span className="tag tag-warn">▼ Rende menos</span> : null}</td>
                </tr>
              ))}
              {!comValor.length && <tr><td colSpan={8} className="hint">Nenhum volume recebido ainda.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {camera && <Scanner aoLer={bipar} aoFechar={() => setCamera(false)} />}
      {entregando && (
        <CanhotoModal carga={entregando} usuario={p.usuario} aoFechar={() => setEntregando(null)} aoConfirmar={(cn) => {
          acoes.entregar(entregando, cn);
          setAviso({ t: `${entregando.id} ENTREGUE para ${cn.recebidoPor}. Canhoto guardado, frete liberado para cobrança.`, tipo: 'ok' });
          setEntregando(null);
        }} />
      )}
    </section>
  );
}

/* ================= Estufagem ================= */
export function Estufagem(p: ModProps) {
  const { S } = p;
  const acoes = useAcoes(p);
  const pode = p.pode('estufagem');
  const [sel, setSel] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const av = avaliarEstufagem(S);
  const cen = cenarioAtual(S);
  const cap = capZonaM3(S);
  const pendentes = cargasAtivas(S).filter((c) => !c.zona && c.status === 'porto');

  const mover = (id: string, zona: string | null) => {
    const c = S.cargas.find((x) => x.id === id);
    if (!c || !pode) return;
    if (zona) acoes.embarcar(c, zona); else acoes.devolver(c);
    setSel(null);
  };

  const cartao = (c: Carga) => (
    <div key={c.id}
      className={`cargo ${sel === c.id ? 'selected' : ''} ${arrastando === c.id ? 'dragging' : ''} ${c.status === 'ocorrencia' ? 'com-ocorrencia' : ''}`}
      draggable={pode}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.id); setArrastando(c.id); }}
      onDragEnd={() => setArrastando(null)}
      onClick={(e) => {
        e.stopPropagation();
        if (!pode) return;
        if (c.zona) { if (confirm(`Devolver "${c.nome}" ao porto?`)) mover(c.id, null); }
        else setSel(sel === c.id ? null : c.id);
      }}>
      <div className="c-top">
        <span className="c-name">{c.nome}</span>
        <span className="dest" style={{ background: corDestino(S, c.destino) }}>{c.destino}</span>
      </div>
      <div className="c-meta"><span className="qr">{c.id}</span> · {fmtNum(c.peso)} kg · {fmtNum(c.m3, 1)} m³ · {c.tipo}</div>
    </div>
  );

  return (
    <section className="module active">
      <Cabecalho titulo='Estufagem LIFO — o "Tetris" do porão'>
        Arraste a carga para uma zona, ou toque na carga e depois na zona. <b>Primeira parada perto da boca/proa</b>, última no fundo/popa. Toque numa carga embarcada para devolvê-la ao porto.
      </Cabecalho>
      <Nota curto="carga na ordem certa evita remexer o porão em cada escala e reduz avaria por manuseio." longo="mais cubagem aproveitada por viagem com a mesma embarcação e o mesmo custo fixo." />
      <SoLeitura pode={pode} />

      <div className="pilha-alertas">
        {av.viol.map((v, i) => (
          <div className="alert alert-bad" key={i}>🚨 <span><b>Ordem LIFO:</b> “{v.a.nome}” desce em <b>{v.a.destino}</b>, mas está atrás de carga de <b>{v.b.destino}</b>. Leve-a para mais perto da boca/proa.</span></div>
        ))}
        {av.pesoT > av.limT && <div className="alert alert-bad">⛔ <span><b>Calado excedido:</b> {fmtNum(av.pesoT, 1)} t contra limite de {av.limT} t ({cen.nome}). Retire {fmtNum(av.pesoT - av.limT, 1)} t ou programe transbordo.</span></div>}
        {av.occ > 100 && <div className="alert alert-bad">📦 <span><b>Cubagem excedida:</b> {fmtNum(cubagemTotal(S), 1)} m³ em porão de {S.config.capM3} m³.</span></div>}
        {av.zonasCheias.map((z) => <div className="alert alert-warn" key={z.id}>📦 <span><b>{z.nome} · {z.lado}</b> passou da capacidade da zona ({fmtNum(cap, 1)} m³).</span></div>)}
        {av.eq.dif > LIMITE_DESEQUILIBRIO && embarcadas(S).length > 0 && <div className="alert alert-warn">⚖️ <span><b>Desequilíbrio:</b> {fmtNum(av.eq.dif)}% de diferença entre bombordo e boreste. Redistribua para não adernar.</span></div>}
        {av.aprovada && <div className="alert alert-ok">✅ <span><b>Estufagem aprovada:</b> ordem LIFO certa, peso dentro do calado, espaço dentro da capacidade e lados equilibrados.</span></div>}
      </div>

      <div className="stow-wrap">
        <div className="card">
          <h3 className="card-t">🏗️ No porto ({pendentes.length})</h3>
          <p className="hint" style={{ margin: '0 0 12px' }}>{sel ? 'Agora toque na zona de destino.' : 'Arraste, ou toque para selecionar.'}</p>
          <div className="cargo-list">
            {pendentes.map(cartao)}
            {!pendentes.length && <div className="zone-empty">🎉 Nada pendente no porto.</div>}
          </div>
          {pode && pendentes.length > 0 && (
            <button className="btn btn-linha" style={{ width: '100%', marginTop: 12 }} onClick={() => {
              let s2 = S;
              let sobrou = 0;
              // maiores primeiro: encaixa melhor
              for (const c of [...pendentes].sort((a, b) => b.m3 - a.m3)) {
                const z = sugerirZona(s2, c);
                if (!z) { sobrou++; continue; }
                s2 = { ...s2, cargas: s2.cargas.map((x) => (x.id === c.id ? { ...x, zona: z } : x)) };
              }
              p.atualizar((s) => ({ ...s, cargas: s.cargas.map((x) => {
                const n = s2.cargas.find((y) => y.id === x.id);
                return n && n.zona && !x.zona && x.status === 'porto' ? { ...x, zona: n.zona, status: 'embarcado', atualizadoEm: agora() } : x;
              }) }));
              p.avisar(sobrou ? `Cargas posicionadas pela regra LIFO. ${sobrou} volume(s) ficaram no porto por falta de espaço adequado.` : 'Cargas posicionadas pela regra LIFO. Confira os alertas acima.', sobrou ? 'warn' : 'ok');
            }}>🤖 Posicionar tudo pela regra LIFO</button>
          )}
        </div>
        <div>
          <div className="ship">
            <div className="ship-head"><span>⬅ Popa / Fundo</span><span>Porão</span><span>Boca / Proa ➡</span></div>
            <div className="zones">
              {ZONAS.map((z) => {
                const itens = embarcadas(S).filter((c) => c.zona === z.id);
                const m3 = itens.reduce((a, c) => a + c.m3, 0);
                return (
                  <div key={z.id} className={`zone ${sobre === z.id ? 'over' : ''} ${sel ? 'alvo' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setSobre(z.id); }}
                    onDragLeave={() => setSobre(null)}
                    onDrop={(e) => { e.preventDefault(); setSobre(null); mover(e.dataTransfer.getData('text/plain'), z.id); }}
                    onClick={() => { if (sel) mover(sel, z.id); }}>
                    <h4>{z.nome} · {z.lado}<span>{fmtNum(itens.reduce((a, c) => a + c.peso, 0) / 1000, 1)} t</span></h4>
                    <Barra pct={(m3 / cap) * 100} cor={m3 > cap ? 'var(--coral)' : 'var(--emerald)'} altura={7} />
                    <div className="vs" style={{ marginBottom: 8 }}><span>{fmtNum(m3, 1)} / {fmtNum(cap, 1)} m³</span><span>livre <b>{fmtNum(Math.max(cap - m3, 0), 1)} m³</b></span></div>
                    {itens.map(cartao)}
                    {!itens.length && <div className="zone-empty">Solte cargas aqui</div>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="meters">
            <div className="card meter">
              <h4>Ocupação (cubagem)</h4>
              <div className="m-val">{fmtNum(av.occ)}%</div>
              <Barra pct={av.occ} cor={av.occ > 100 ? 'var(--coral)' : av.occ >= S.config.metas.ocupacao ? 'var(--emerald)' : '#f59e0b'} />
              <div className="vs"><span>{fmtNum(cubagemTotal(S), 1)} de {S.config.capM3} m³ · livre {fmtNum(Math.max(S.config.capM3 - cubagemTotal(S), 0), 1)} m³</span></div>
            </div>
            <div className="card meter">
              <h4>Peso × calado</h4>
              <div className="m-val">{fmtNum(av.pesoT, 1)} t</div>
              <Barra pct={(av.pesoT / av.limT) * 100} cor={av.pesoT > av.limT ? 'var(--coral)' : av.pesoT > av.limT * 0.9 ? '#f59e0b' : 'var(--navy3)'} />
              <div className="vs"><span>Limite ({cen.nome}): {av.limT} t</span></div>
            </div>
            <div className="card meter">
              <h4>Bombordo × boreste</h4>
              <div className="balance">
                <div className="bb" style={{ width: (av.eq.bb / av.eq.tot) * 100 + '%' }} />
                <div className="be" style={{ width: (av.eq.be / av.eq.tot) * 100 + '%' }} />
              </div>
              <div className="vs"><span>🔵 {fmtNum((av.eq.bb / av.eq.tot) * 100)}%</span><span>🟠 {fmtNum((av.eq.be / av.eq.tot) * 100)}%</span></div>
              <p className="hint">{av.eq.dif <= LIMITE_DESEQUILIBRIO ? `✅ Equilibrada (diferença ≤ ${LIMITE_DESEQUILIBRIO}%).` : `⚠️ Diferença de ${fmtNum(av.eq.dif)}%.`}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================= Volumes & entregas ================= */
export function Volumes(p: ModProps) {
  const { S } = p;
  const acoes = useAcoes(p);
  const pode = p.pode('volumes');
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<'todos' | 'pendentes' | 'ocorrencia' | 'entregue'>('todos');
  const [entregando, setEntregando] = useState<Carga | null>(null);
  const [vendo, setVendo] = useState<Carga | null>(null);
  const [ocorr, setOcorr] = useState<Carga | null>(null);
  const todas = cargasAtivas(S);
  const entregues = todas.filter((c) => c.status === 'entregue').length;
  const nOcorr = todas.filter((c) => c.status === 'ocorrencia').length;
  const q = busca.trim().toLowerCase();
  const visiveis = todas.filter((c) =>
    (!q || [c.id, c.nome, c.recebedor, c.remetente].some((x) => x?.toLowerCase().includes(q))) &&
    (filtro === 'todos' || (filtro === 'pendentes' && (c.status === 'porto' || c.status === 'embarcado')) || c.status === filtro));

  const acaoStatus = (c: Carga) => {
    if (!pode) return;
    if (c.status === 'porto') {
      const z = acoes.embarcar(c);
      if (z) p.avisar(`${c.id} embarcado em ${ZONAS.find((x) => x.id === z)!.nome} · ${ZONAS.find((x) => x.id === z)!.lado}.`, 'ok');
    } else if (c.status === 'embarcado') setEntregando(c);
    else if (c.status === 'entregue') setVendo(c);
    else if (c.status === 'ocorrencia') { if (confirm(`Resolver a ocorrência de ${c.id}? (${c.ocorrencia ?? ''})`)) acoes.resolver(c); }
  };

  return (
    <section className="module active">
      <Cabecalho titulo="Volumes e Entregas">
        Cada volume com código, destino e situação. Na entrega, o <b>canhoto digital</b> guarda nome, assinatura e foto de quem recebeu.
      </Cabecalho>
      <Nota curto={'canhoto com assinatura e foto encerra a discussão "entregou ou não entregou" e libera a cobrança no mesmo dia.'} longo="histórico de entregas por município vira argumento comercial com prefeituras e distribuidoras." />
      <SoLeitura pode={pode} />

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="linha-entre">
          <h3 className="card-t" style={{ margin: 0 }}>Progresso das entregas</h3>
          <span className={`tag ${nOcorr ? 'tag-bad' : entregues === todas.length && todas.length ? 'tag-ok' : 'tag-warn'}`}>
            {entregues} de {todas.length} entregues{nOcorr ? ` · ${nOcorr} ocorrência(s)` : ''}
          </span>
        </div>
        <Barra pct={todas.length ? (entregues / todas.length) * 100 : 0} cor="var(--emerald)" altura={14} />
        <div className="filtros">
          <input className="scan-input" placeholder="Buscar por código, mercadoria, recebedor..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div className="chips">
            {([['todos', 'Todos'], ['pendentes', 'Pendentes'], ['ocorrencia', 'Ocorrências'], ['entregue', 'Entregues']] as const).map(([k, t]) => (
              <button key={k} className={filtro === k ? 'on' : ''} onClick={() => setFiltro(k)}>{t}</button>
            ))}
          </div>
        </div>
      </div>

      {nomesDestinos(S).map((dest) => {
        const itens = visiveis.filter((c) => c.destino === dest);
        if (!itens.length) return null;
        return (
          <div className="card vol-group" key={dest}>
            <h3>
              <span className="dest" style={{ background: corDestino(S, dest) }}>{dest}</span>
              <span className="hint" style={{ margin: 0 }}>{itens.length} volume(s) · {fmtNum(itens.reduce((a, c) => a + c.peso, 0))} kg</span>
            </h3>
            <div className="tabela-rolagem">
              <table>
                <thead><tr><th>Código</th><th>Volume</th><th>Peso</th><th>Situação</th><th></th></tr></thead>
                <tbody>
                  {itens.map((c) => (
                    <tr key={c.id}>
                      <td><span className="qr">{c.id}</span></td>
                      <td><b>{c.nome}</b><br /><span className="hint">
                        {c.recebedor}{c.zona ? ` · ${ZONAS.find((z) => z.id === c.zona)!.nome} ${ZONAS.find((z) => z.id === c.zona)!.lado}` : ''}
                        {c.status === 'ocorrencia' && c.ocorrencia ? ` · ⚠️ ${c.ocorrencia}` : ''}
                        {c.canhoto ? ` · recebido por ${c.canhoto.recebidoPor}` : ''}
                      </span></td>
                      <td>{fmtNum(c.peso)} kg</td>
                      <td>
                        <button className={`status-btn st-${c.status}`} disabled={!pode && c.status !== 'entregue'} onClick={() => (c.status === 'entregue' ? setVendo(c) : acaoStatus(c))}>
                          {STATUS_LABEL[c.status]}
                        </button>
                        {pode && c.status !== 'entregue' && <div className="hint" style={{ marginTop: 2 }}>{c.status === 'porto' ? (p.pode('estufagem') ? 'toque p/ embarcar' : 'aguardando embarque') : c.status === 'embarcado' ? 'toque p/ entregar' : 'toque p/ resolver'}</div>}
                      </td>
                      <td className="acoes">
                        {pode && c.status !== 'entregue' && c.status !== 'ocorrencia' && <button className="mini perigo" onClick={() => setOcorr(c)}>⚠️ Ocorrência</button>}
                        {pode && c.status === 'entregue' && <button className="mini" onClick={() => { if (confirm(`Desfazer a entrega de ${c.id}? O canhoto será apagado.`)) acoes.desfazerEntrega(c); }}>Desfazer</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {!visiveis.length && <div className="card hint">Nenhum volume encontrado.</div>}

      {entregando && <CanhotoModal carga={entregando} usuario={p.usuario} aoFechar={() => setEntregando(null)} aoConfirmar={(cn) => { acoes.entregar(entregando, cn); p.avisar(`${entregando.id} entregue para ${cn.recebidoPor}.`, 'ok'); setEntregando(null); }} />}
      {vendo?.canhoto && <VerCanhoto carga={vendo} aoFechar={() => setVendo(null)} />}
      {ocorr && <OcorrenciaModal carga={ocorr} aoFechar={() => setOcorr(null)} aoSalvar={(t) => { acoes.ocorrencia(ocorr, t); setOcorr(null); }} />}
    </section>
  );
}

