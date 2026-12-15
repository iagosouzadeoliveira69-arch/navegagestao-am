import { useState } from 'react';
import {
  corDestino, fmtBRL, fmtNum, lotacaoTrechos, novoCodigoUnico, paradas, passagensAtivas, precoPassagem,
  previsoes, fmtDataHora, receitaPassagens, vagasEntre,
  type Passagem, type TipoPassagem,
} from '../lib/domain';
import { Barra, Cabecalho, CodigoBarras, Modal, Nota, SoLeitura, agora, corFaixa, imprimir, type ModProps } from './comum';
import { BotaoPix, CobrarPixModal, baixaManual, type CobrancaPix } from './Pix';

/* Venda de passagens com lotação por trecho: o bilheteiro só consegue vender
   se houver vaga em todos os trechos entre a origem e o destino do passageiro. */
export function Passagens(p: ModProps) {
  const { S } = p;
  const pode = p.pode('passagens');
  const ps = paradas(S);
  const [form, setForm] = useState({ nome: '', documento: '', origem: ps[0], destino: ps[1] ?? '', tipo: 'rede' as TipoPassagem });
  const [bilhete, setBilhete] = useState<Passagem | null>(null);
  const [cobrando, setCobrando] = useState<Passagem | null>(null);
  const [busca, setBusca] = useState('');
  const lot = lotacaoTrechos(S);
  const vagas = vagasEntre(S, form.origem, form.destino);
  const preco = precoPassagem(S, form.origem, form.destino, form.tipo);
  const destinosValidos = ps.slice(ps.indexOf(form.origem) + 1);
  const prev = previsoes(S);

  function vender() {
    if (!pode) return;
    if (!form.nome.trim()) { p.avisar('Informe o nome do passageiro.', 'bad'); return; }
    if (vagas <= 0) { p.avisar('Sem vagas em algum trecho deste percurso. Não venda acima da lotação.', 'bad'); return; }
    const nova: Passagem = {
      id: novoCodigoUnico('PS', S.passagens.map((x) => x.id), 8), nome: form.nome.trim(), documento: form.documento.trim() || undefined,
      origem: form.origem, destino: form.destino, tipo: form.tipo, valor: preco, status: 'vendida',
      vendidoPor: p.usuario, atualizadoEm: agora(),
    };
    p.atualizar((s) => ({ ...s, passagens: [...s.passagens, nova] }));
    setBilhete(nova);
    setForm({ ...form, nome: '', documento: '' });
  }
  const mudar = (id: string, status: Passagem['status']) =>
    p.atualizar((s) => ({ ...s, passagens: s.passagens.map((x) => (x.id === id ? { ...x, status, atualizadoEm: agora() } : x)) }));

  const q = busca.trim().toLowerCase();
  const lista = [...S.passagens].reverse().filter((x) => !q || x.nome.toLowerCase().includes(q) || x.id.toLowerCase().includes(q));
  const chegada = prev.find((x) => x.destino === form.destino);

  return (
    <section className="module active">
      <Cabecalho titulo="Passagens e Lotação">
        Venda com controle de vagas <b>por trecho</b> e previsão de chegada. A receita entra direto no DRE da viagem.
      </Cabecalho>
      <Nota curto="nunca vender lugar que não existe e responder na hora “que horas a balsa chega?”." longo="vendas por agente viram comissão justa e carteira de clientes da linha." />
      <SoLeitura pode={pode} />

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', alignItems: 'start' }}>
        <div className="card">
          <h3 className="card-t">🎟️ Vender passagem</h3>
          <div className="form-grid">
            <label className="cheio">Passageiro<input value={form.nome} disabled={!pode} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Nome completo" /></label>
            <label>Documento<input value={form.documento} disabled={!pode} onChange={(e) => setForm({ ...form, documento: e.target.value })} placeholder="RG ou CPF" /></label>
            <label>Acomodação
              <select value={form.tipo} disabled={!pode} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoPassagem })}>
                <option value="rede">Rede</option><option value="camarote">Camarote</option>
              </select>
            </label>
            <label>Embarque em
              <select value={form.origem} disabled={!pode} onChange={(e) => {
                const o = e.target.value;
                const dv = ps.slice(ps.indexOf(o) + 1);
                setForm({ ...form, origem: o, destino: dv.includes(form.destino) ? form.destino : dv[0] });
              }}>
                {ps.slice(0, -1).map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label>Desembarque em
              <select value={form.destino} disabled={!pode} onChange={(e) => setForm({ ...form, destino: e.target.value })}>
                {destinosValidos.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          </div>
          <div className="vs" style={{ margin: '14px 0' }}>
            <span>Valor: <b>{fmtBRL(preco)}</b></span>
            <span className={vagas > 0 ? '' : 'texto-perigo'}>Vagas neste percurso: <b>{vagas}</b></span>
          </div>
          {chegada && form.origem === S.config.origem && <p className="hint">Chegada prevista em {form.destino}: <b>{fmtDataHora(chegada.chegada)}</b></p>}
          <button className="btn btn-primario" style={{ width: '100%' }} disabled={!pode || vagas <= 0} onClick={vender}>
            {vagas > 0 ? 'Vender e emitir bilhete' : 'Lotado neste percurso'}
          </button>
        </div>

        <div className="card">
          <h3 className="card-t">🚢 Lotação por trecho</h3>
          {lot.map((t) => (
            <div key={t.de} style={{ marginBottom: 10 }}>
              <div className="vs"><span>{t.de} → {t.para}</span><span><b>{t.qtd}</b>/{t.cap} · {t.livres} vagas</span></div>
              <Barra pct={(t.qtd / t.cap) * 100} cor={corFaixa(t.qtd < t.cap * 0.9, t.qtd <= t.cap)} />
            </div>
          ))}
          <div className="vs" style={{ marginTop: 10 }}>
            <span>Passagens ativas: <b>{passagensAtivas(S).length}</b></span>
            <span>Receita: <b>{fmtBRL(receitaPassagens(S))}</b></span>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="linha-entre">
          <h3 className="card-t" style={{ margin: 0 }}>Lista de passageiros (manifesto)</h3>
          <input className="scan-input" style={{ maxWidth: 280 }} placeholder="Buscar nome ou bilhete" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div className="tabela-rolagem" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Bilhete</th><th>Passageiro</th><th>Percurso</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>
              {lista.map((x) => (
                <tr key={x.id} className={x.status === 'cancelada' ? 'riscado' : ''}>
                  <td><span className="qr">{x.id}</span></td>
                  <td><b>{x.nome}</b>{x.documento ? <><br /><span className="hint">{x.documento}</span></> : null}</td>
                  <td>{x.origem} → <span className="dest" style={{ background: corDestino(S, x.destino) }}>{x.destino}</span><br /><span className="hint">{x.tipo}</span></td>
                  <td>{fmtBRL(x.valor)}</td>
                  <td>{{ vendida: '🎟️ Vendida', embarcado: '🚢 A bordo', desembarcado: '✅ Desembarcou', cancelada: '✖ Cancelada' }[x.status]}</td>
                  <td className="acoes">
                    {pode && x.status === 'vendida' && <button className="mini" onClick={() => mudar(x.id, 'embarcado')}>Embarcou</button>}
                    {pode && x.status === 'embarcado' && <button className="mini" onClick={() => mudar(x.id, 'desembarcado')}>Desembarcou</button>}
                    {pode && x.status === 'vendida' && <button className="mini perigo" onClick={() => { if (confirm(`Cancelar o bilhete ${x.id} de ${x.nome}?`)) mudar(x.id, 'cancelada'); }}>Cancelar</button>}
                    <button className="mini" onClick={() => setBilhete(x)}>Bilhete</button>
                    {x.status !== 'cancelada' && <BotaoPix pago={x.pagamento} aoClicar={() => setCobrando(x)} />}
                  </td>
                </tr>
              ))}
              {!lista.length && <tr><td colSpan={6} className="hint">Nenhuma passagem.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint">{fmtNum(S.passagens.filter((x) => x.status === 'embarcado').length)} a bordo agora.</p>
      </div>

      {bilhete && (
        <Modal titulo="Bilhete de passagem" aoFechar={() => setBilhete(null)}>
          <div className="card etiqueta">
            <div className="linha-entre"><b style={{ fontSize: 18 }}>{bilhete.origem} → {bilhete.destino}</b><span className="tag tag-ok">{bilhete.tipo}</span></div>
            <div style={{ fontSize: 16, marginTop: 6 }}>{bilhete.nome}</div>
            {bilhete.documento && <div className="kpi-sub">Doc.: {bilhete.documento}</div>}
            <div className="kpi-sub">{S.config.empresa} · {S.config.embarcacao} · {S.viagemNome}{S.saida ? ` · saída ${fmtDataHora(new Date(S.saida))}` : ''}</div>
            <div className="kpi-sub">Valor: <b>{fmtBRL(bilhete.valor)}</b>{bilhete.vendidoPor ? ` · vendido por ${bilhete.vendidoPor}` : ''}</div>
            <CodigoBarras codigo={bilhete.id} />
            <div className="etq-codigo">{bilhete.id}</div>
          </div>
          <div className="botoes" style={{ marginTop: 10 }}>
            <button className="btn btn-linha" onClick={() => imprimir('etiqueta')}>🖨️ Imprimir bilhete</button>
            <button className="btn btn-primario" onClick={() => setCobrando(bilhete)}>
              {bilhete.pagamento?.status === 'pago' ? '✅ Pagamento registrado' : '💸 Cobrar via Pix'}
            </button>
          </div>
        </Modal>
      )}
      {cobrando && (
        <CobrarPixModal S={S} podeBaixar={pode} avisar={p.avisar} aoFechar={() => setCobrando(null)}
          cobranca={{ titulo: `Passagem ${cobrando.id} — ${cobrando.nome} (${cobrando.origem} → ${cobrando.destino})`, valor: cobrando.valor, txid: cobrando.id, pago: cobrando.pagamento } satisfies CobrancaPix}
          aoBaixar={(forma) => {
            p.atualizar((s) => ({ ...s, passagens: s.passagens.map((x) => (x.id === cobrando.id ? { ...x, pagamento: baixaManual(forma, p.usuario), atualizadoEm: agora() } : x)) }));
            p.avisar(`Baixa registrada: passagem ${cobrando.id} paga (${forma}).`, 'ok');
            setCobrando(null);
          }}
          aoDesfazer={() => {
            p.atualizar((s) => ({ ...s, passagens: s.passagens.map((x) => (x.id === cobrando.id ? { ...x, pagamento: { status: 'pendente' as const }, atualizadoEm: agora() } : x)) }));
            setCobrando(null);
          }} />
      )}
    </section>
  );
}
