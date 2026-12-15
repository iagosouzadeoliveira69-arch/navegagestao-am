import {
  cenarioAtual, cenarioPelaRegua, consumoLh, consumoReal, dieselViagem, fmtBRL, fmtNum, freteBase, horasViagem,
  limiteKg, nomesDestinos, pesoRealT, pesoSimuladoT, pesoTotalKg,
  type Cenario, type Combustivel as TComb,
} from '../lib/domain';
import { useState } from 'react';
import { URL_PORTO_MANAUS, buscarCotaRio, type LeituraRio } from '../lib/rio';
import { Barra, Cabecalho, CampoNum, Nota, SoLeitura, agora, type ModProps } from './comum';

/* ================= Combustível ================= */
export function Combustivel(p: ModProps) {
  const { S } = p;
  const pode = p.pode('combustivel');
  const f = S.combustivel;
  const cfg = S.config;
  const pesoSim = pesoSimuladoT(S);
  const horas = horasViagem(S);
  const lh = consumoLh(cfg, f.sentido, pesoSim, f.rpm);
  const lhRotacaoEconomica = consumoLh(cfg, f.sentido, pesoSim, cfg.rpmMeta);
  const economia = Math.max(lh - lhRotacaoEconomica, 0) * horas * f.diesel;
  const real = consumoReal(S);
  const dv = dieselViagem(S);
  const lhEstimadoReal = consumoLh(cfg, f.sentido, pesoRealT(S), f.rpm);
  const set = (patch: Partial<TComb>) => pode && p.atualizar((s) => ({ ...s, combustivel: { ...s.combustivel, ...patch } }));

  return (
    <section className="module active">
      <Cabecalho titulo="Combustível e Horímetro">
        Diesel é o maior custo da viagem. Use o <b>simulador</b> para decidir a rotação e registre o <b>horímetro e os litros reais</b>: o DRE passa a usar o consumo medido.
      </Cabecalho>
      <Nota curto="meta de RPM por trecho e horímetro conferido reduzem o diesel sem atrasar a chegada de forma perceptível." longo="a curva de consumo real por embarcação e estação orienta manutenção e troca de motor na hora certa." />
      <SoLeitura pode={pode} />

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        <div className="card">
          <h3 className="card-t">🎚️ Simulador de consumo</h3>
          <div className="seg">
            <button className={f.sentido === 'subindo' ? 'on' : ''} disabled={!pode} onClick={() => set({ sentido: 'subindo' })}>⬆️ Subindo</button>
            <button className={f.sentido === 'descendo' ? 'on' : ''} disabled={!pode} onClick={() => set({ sentido: 'descendo' })}>⬇️ Descendo</button>
          </div>
          <div className="slider-row">
            <label>Peso embarcado <output>{fmtNum(pesoSim, 1)} t {f.pesoSimT == null ? '(real)' : '(simulado)'}</output></label>
            <input type="range" min={0} max={Math.max(60, Math.ceil(pesoRealT(S)))} step={1} value={Math.round(pesoSim)} disabled={!pode} onChange={(e) => set({ pesoSimT: Number(e.target.value) })} />
            {f.pesoSimT != null && <button className="mini" onClick={() => set({ pesoSimT: null })}>↺ Voltar para o peso real ({fmtNum(pesoRealT(S), 1)} t)</button>}
          </div>
          <div className="slider-row">
            <label>Rotação do motor <output>{fmtNum(f.rpm)} RPM</output></label>
            <input type="range" min={900} max={1800} step={25} value={f.rpm} disabled={!pode} onChange={(e) => set({ rpm: Number(e.target.value) })} />
          </div>
          <div className="slider-row">
            <label>Preço do diesel <output>R$ {fmtNum(f.diesel, 2)}/L</output></label>
            <input type="range" min={4} max={10} step={0.05} value={f.diesel} disabled={!pode} onChange={(e) => set({ diesel: Number(e.target.value) })} />
          </div>
          <p className="hint">Meta de rotação econômica: <b>{fmtNum(cfg.rpmMeta)} RPM</b>. O consumo cresce perto do cubo da rotação; a velocidade cresce bem menos. Curva de referência: ajuste nas Configurações com os seus números reais.</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="kpi-label">Consumo simulado
              <span className={`tag ${f.rpm <= cfg.rpmMeta + 50 ? 'tag-ok' : f.rpm <= cfg.rpmMeta + 250 ? 'tag-warn' : 'tag-bad'}`}>
                {f.rpm <= cfg.rpmMeta + 50 ? 'Na meta' : f.rpm <= cfg.rpmMeta + 250 ? 'Acima da meta' : 'Queimando dinheiro'}
              </span>
            </div>
            <div className="big-number">{fmtNum(lh)} L/h</div>
            <p className="kpi-sub">{fmtNum(horas)} h {f.sentido === 'subindo' ? 'subindo' : 'descendo'} = {fmtNum(lh * horas)} L ≈ {fmtBRL(lh * horas * f.diesel)}.</p>
            <Barra pct={(lh / 180) * 100} cor={f.rpm <= cfg.rpmMeta + 50 ? 'var(--emerald)' : f.rpm <= cfg.rpmMeta + 250 ? '#f59e0b' : 'var(--coral)'} />
            <div className="vs"><span>Meta (Configurações): <b>{fmtNum(cfg.metas.lh)} L/h</b></span><span>Simulado: <b>{fmtNum(lh)} L/h</b></span></div>
            <p className="hint">Na rotação econômica ({fmtNum(cfg.rpmMeta)} RPM), o consumo estimado é {fmtNum(lhRotacaoEconomica)} L/h com este peso.</p>
          </div>
          <div className="card" style={{ borderColor: economia > 0 ? '#f3ddae' : '#bfe8d6', background: economia > 0 ? '#fffaf0' : 'var(--emerald-bg)' }}>
            <div className="kpi-label">Economia voltando para a meta</div>
            <div className="big-number" style={{ color: 'var(--emerald)' }}>{fmtBRL(economia)}</div>
            <p className="kpi-sub">{economia > 0 ? `por viagem, baixando de ${fmtNum(f.rpm)} para ${fmtNum(cfg.rpmMeta)} RPM.` : 'Já está na rotação econômica.'}</p>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">📒 Registro real da viagem (horímetro e abastecimento)</h3>
        <div className="form-grid tres">
          <label>Horímetro na saída (h)<CampoNum valor={f.horimetroInicio} passo={0.1} desabilitado={!pode} aoMudar={(v) => set({ horimetroInicio: v })} placeholder="ex.: 12450,0" /></label>
          <label>Horímetro na chegada (h)<CampoNum valor={f.horimetroFim} passo={0.1} desabilitado={!pode} aoMudar={(v) => set({ horimetroFim: v })} placeholder="ex.: 12518,5" /></label>
          <label>Litros consumidos na viagem<CampoNum valor={f.litrosAbastecidos} passo={1} desabilitado={!pode} aoMudar={(v) => set({ litrosAbastecidos: v })} placeholder="medido no tanque/abastecimento" /></label>
        </div>
        <div className="grid grid-kpi" style={{ marginTop: 14 }}>
          <div><div className="kpi-label">Horas de motor</div><div className="kpi-value" style={{ fontSize: 26 }}>{real.horas != null ? fmtNum(real.horas, 1) + ' h' : '—'}</div></div>
          <div><div className="kpi-label">Consumo real</div><div className="kpi-value" style={{ fontSize: 26 }}>{real.lh != null ? fmtNum(real.lh, 1) + ' L/h' : '—'}</div>
            {real.lh != null && <div className="kpi-sub">Estimativa era {fmtNum(lhEstimadoReal)} L/h ({real.lh > lhEstimadoReal ? '+' : ''}{fmtNum(((real.lh - lhEstimadoReal) / lhEstimadoReal) * 100)}%)</div>}</div>
          <div><div className="kpi-label">Diesel no DRE</div><div className="kpi-value" style={{ fontSize: 26 }}>{fmtBRL(dv.custo)}</div>
            <div className="kpi-sub">{dv.real ? `real: ${fmtNum(dv.litros)} L` : `estimado pelo peso real (${fmtNum(pesoRealT(S), 1)} t): ${fmtNum(dv.litros)} L`}</div></div>
        </div>
        {real.lh != null && real.lh > lhEstimadoReal * 1.15 && <div className="alert alert-warn" style={{ marginTop: 12 }}>⚠️ Consumo real 15% acima do esperado: confira rotação, casco, hélice, filtros e possível desvio de combustível.</div>}
      </div>
    </section>
  );
}

/* ================= Seca ================= */
export function Seca(p: ModProps) {
  const { S } = p;
  const pode = p.pode('seca');
  const cen = cenarioAtual(S);
  const pesoT = pesoTotalKg(S) / 1000;
  const dests = nomesDestinos(S);
  const trechoRaso = dests.length >= 2 ? `${dests[dests.length - 2]} → ${dests[dests.length - 1]}` : dests[0] ?? '';
  const sugerido = S.reguaHoje != null ? cenarioPelaRegua(S.config, S.reguaHoje) : null;
  const [leitura, setLeitura] = useState<LeituraRio | null>(null);
  const [buscandoRio, setBuscandoRio] = useState(false);
  const [erroRio, setErroRio] = useState('');
  const fonteAuto = S.config.rio.fonte !== 'manual';
  const buscarRio = async () => {
    setBuscandoRio(true); setErroRio('');
    try { setLeitura(await buscarCotaRio(S.config.rio)); }
    catch (e) { setLeitura(null); setErroRio(e instanceof Error ? e.message : 'Falha ao buscar a cota.'); }
    finally { setBuscandoRio(false); }
  };
  const aplicarLeitura = (l: LeituraRio) => p.atualizar((s) => ({
    ...s, reguaHoje: l.regua,
    reguaInfo: { fonte: l.fonte, dataMedicao: l.dataMedicao, obtidoEm: l.obtidoEm },
  }));
  const cards = [
    { label: 'Régua', value: fmtNum(S.reguaHoje ?? cen.regua, 1) + ' m', sub: S.reguaHoje != null ? 'medição de hoje' : `referência do cenário ${cen.nome}`, pct: ((S.reguaHoje ?? cen.regua) / 30) * 100, cor: S.cenario === 'cheia' ? 'var(--emerald)' : S.cenario === 'vazante' ? '#f59e0b' : 'var(--coral)' },
    { label: 'Limite de peso (calado)', value: cen.limiteT + ' t', sub: 'aplicado na estufagem', pct: (cen.limiteT / Math.max(...Object.values(S.config.cenarios).map((c) => c.limiteT))) * 100, cor: 'var(--navy3)' },
    { label: 'Taxa de seca no frete', value: '+' + fmtNum(cen.taxaSeca * 100) + '%', sub: cen.taxaSeca ? `${fmtBRL(freteBase(S) * cen.taxaSeca)} sobre o frete embarcado` : 'sem taxa neste cenário', pct: cen.taxaSeca * 400, cor: '#f59e0b' },
    { label: 'Transbordo (baldeio)', value: cen.transbordo ? 'Necessário' : 'Não', sub: cen.transbordo ? `trecho raso ${trechoRaso} · ${fmtBRL(S.config.custoTransbordo)}` : 'passa carregada', pct: cen.transbordo ? 100 : 8, cor: cen.transbordo ? 'var(--coral)' : 'var(--emerald)' },
  ];

  return (
    <section className="module active">
      <Cabecalho titulo="Contingência para a Seca">
        Registre a <b>régua do dia</b> (Porto de Manaus ou régua local) e o app sugere o cenário. Calado, taxa de seca e transbordo mudam na hora, inclusive no DRE.
      </Cabecalho>
      <Nota curto="taxa de seca calculada e avisada antes do embarque evita prejuízo silencioso e discussão no porto." longo="plano sazonal com embarcações parceiras mantém a linha rodando quando o concorrente para." />
      <SoLeitura pode={pode} />

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', marginBottom: 16 }}>
        <div className="card">
          <h3 className="card-t">📏 Régua de hoje</h3>
          <div className="form-grid">
            <label>Nível medido (m)<CampoNum valor={S.reguaHoje} passo={0.01} desabilitado={!pode} aoMudar={(v) => p.atualizar((s) => ({ ...s, reguaHoje: v, reguaInfo: v == null ? null : { fonte: 'Medição manual', dataMedicao: null, obtidoEm: agora() } }))} placeholder="ex.: 19,35" /></label>
          </div>
          {S.reguaInfo && S.reguaHoje != null && (
            <p className="hint">Fonte da régua atual: <b>{S.reguaInfo.fonte}</b>
              {S.reguaInfo.dataMedicao ? ` · medição de ${S.reguaInfo.dataMedicao.split('-').reverse().join('/')}` : ''}
              {` · registrada em ${new Date(S.reguaInfo.obtidoEm).toLocaleString('pt-BR')}`}.</p>
          )}
          {fonteAuto ? (
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-linha" disabled={!pode || buscandoRio} onClick={buscarRio}>
                {buscandoRio ? 'Buscando cota…' : '🌊 Buscar cota do dia'}
              </button>
              {erroRio && <div className="alert alert-warn" style={{ marginTop: 10 }}>⚠️ {erroRio}</div>}
              {leitura && (
                <div className="alert alert-ok" style={{ marginTop: 10 }}>
                  <span>Cota encontrada: <b>{fmtNum(leitura.regua, 2)} m</b>
                    {leitura.dataMedicao ? ` (${leitura.dataMedicao.split('-').reverse().join('/')})` : ''} — fonte: {leitura.fonte}
                    {leitura.doCache ? ' (cache de hoje)' : ''}.</span>
                  {pode && <button className="mini" onClick={() => { aplicarLeitura(leitura); p.avisar(`Régua atualizada para ${fmtNum(leitura.regua, 2)} m (${leitura.fonte}).`, 'ok'); }}>Usar como régua de hoje</button>}
                </div>
              )}
              <p className="hint">A busca não muda nada sozinha: confira a cota e toque em “Usar”. A digitação manual acima continua valendo e tem prioridade quando você edita.</p>
            </div>
          ) : (
            <p className="hint">Cota automática desligada (Configurações → Nível do rio). Fonte oficial para conferir e digitar: <a href={URL_PORTO_MANAUS} target="_blank" rel="noreferrer">Porto de Manaus — nível do Rio Negro</a>.</p>
          )}
          {sugerido && sugerido !== S.cenario && (
            <div className="alert alert-warn" style={{ marginTop: 10 }}>
              <span>Pela régua, o cenário é <b>{S.config.cenarios[sugerido].nome}</b>.</span>
              {pode && <button className="mini" onClick={() => p.atualizar((s) => ({ ...s, cenario: sugerido }))}>Aplicar</button>}
            </div>
          )}
          <p className="hint">Faixas: cheia a partir de {fmtNum(S.config.limiarRegua.cheia, 1)} m; seca abaixo de {fmtNum(S.config.limiarRegua.seca, 1)} m (ajustáveis nas Configurações). Fonte da cota oficial: boletim diário do Porto de Manaus e do Serviço Geológico do Brasil (SACE/SGB).</p>
        </div>
        <div className="card">
          <h3 className="card-t">🌊 Cenário da viagem</h3>
          <div className="seg">
            {(['cheia', 'vazante', 'seca'] as Cenario[]).map((c) => (
              <button key={c} disabled={!pode}
                className={`${S.cenario === c ? 'on' : ''} ${c === 'vazante' ? 'warn' : c === 'seca' ? 'danger' : ''}`}
                onClick={() => p.atualizar((s) => ({ ...s, cenario: c }))}>
                {c === 'cheia' ? '🌧️ ' : c === 'vazante' ? '🌤️ ' : '🏜️ '}{S.config.cenarios[c].nome}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pilha-alertas">
        {cen.transbordo && <div className="alert alert-bad">🚤 <span><b>Transbordo:</b> no trecho {trechoRaso} a embarcação não passa carregada. Programe embarcações menores parceiras e avise os clientes do atraso.</span></div>}
        {pesoTotalKg(S) > limiteKg(S) && <div className="alert alert-warn">⚖️ <span><b>Carga acima do calado:</b> {fmtNum(pesoT, 1)} t × limite de {cen.limiteT} t. Retire ou transborde o excedente na estufagem.</span></div>}
        {!cen.transbordo && pesoTotalKg(S) <= limiteKg(S) && <div className="alert alert-ok">✅ <span><b>Navegação liberada:</b> até {cen.limiteT} t, sem transbordo{cen.taxaSeca ? '' : ' e sem taxa de seca'}.</span></div>}
      </div>

      <div className="grid grid-kpi">
        {cards.map((k) => (
          <div className="card" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value" style={{ fontSize: 30 }}>{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
            <Barra pct={k.pct} cor={k.cor} />
          </div>
        ))}
      </div>
    </section>
  );
}
