import { useState } from 'react';
import { backupJSON, csvHistorico, csvManifestoCargas, csvPassageiros } from '../lib/arquivos';
import { salvarSnapshotFechamento } from '../lib/snapshots';
import {
  calcDRE, cargasAtivas, cenarioAtual, fecharViagem, fmtBRL, fmtNum, pendenciasRecebimento, pesoRealT,
  podeVerFinanceiro, resumir, resumoRecebimentos, type Cenario, type PendenciaRecebimento,
} from '../lib/domain';
import { Cabecalho, Nota, agora, imprimir, type ModProps } from './comum';
import { CobrarPixModal, baixaManual } from './Pix';

function Linhas({ itens, cor }: { itens: [string, number][]; cor: string }) {
  const max = Math.max(...itens.map((i) => i[1]), 1);
  return <>{itens.map(([nome, valor]) => (
    <div className="dre-row" key={nome}>
      <span>{nome}</span>
      <div className="dre-bar"><i style={{ width: (valor / max) * 100 + '%', background: cor }} /></div>
      <span className="dre-val">{fmtBRL(valor)}</span>
    </div>
  ))}</>;
}

/* ================= DRE ================= */
export function DRE(p: ModProps) {
  const { S } = p;
  const dre = calcDRE(S);
  const receb = resumoRecebimentos(S);
  const pendentes = pendenciasRecebimento(S).filter((i) => !i.pago);
  const [cobrando, setCobrando] = useState<PendenciaRecebimento | null>(null);
  const baixar = (item: PendenciaRecebimento, forma: 'pix' | 'dinheiro' | 'outro') => {
    p.atualizar((s) => item.tipo === 'frete'
      ? { ...s, cargas: s.cargas.map((x) => (x.id === item.id ? { ...x, pagamento: baixaManual(forma, p.usuario), atualizadoEm: agora() } : x)) }
      : { ...s, passagens: s.passagens.map((x) => (x.id === item.id ? { ...x, pagamento: baixaManual(forma, p.usuario), atualizadoEm: agora() } : x)) });
    p.avisar(`Baixa registrada: ${item.descricao} (${forma}).`, 'ok');
    setCobrando(null);
  };
  const cen = cenarioAtual(S);
  const pendentesFrete = cargasAtivas(S).filter((c) => c.status === 'porto');
  return (
    <section className="module active">
      <Cabecalho titulo="DRE da Viagem">
        Receita menos custo, <b>por viagem</b>. Frete das cargas embarcadas e entregues, passagens vendidas, diesel pelo peso real ou pelo consumo medido, e custos das Configurações.
      </Cabecalho>
      <Nota curto="descobrir qual rota e estação dão prejuízo de verdade e corrigir preço ou frequência antes de sangrar o caixa." longo="margem conhecida por linha sustenta crédito, investimento em frota e negociação com grandes embarcadores." />
      <div className="card">
        <h3 className="card-t">Receitas</h3>
        <Linhas itens={dre.receitas} cor="var(--emerald)" />
        <div className="dre-row sem-linha"><b>Receita total</b><span /><span className="dre-val">{fmtBRL(dre.receita)}</span></div>
        <h3 className="card-t" style={{ marginTop: 20 }}>Custos</h3>
        <Linhas itens={dre.custos} cor="var(--coral)" />
        <div className="dre-row sem-linha"><b>Custo total</b><span /><span className="dre-val">{fmtBRL(dre.totalCustos)}</span></div>
        <div className="dre-total">
          <div>
            <div className="dre-total-t">Lucro da viagem</div>
            <div className="hint" style={{ color: '#b9cddd' }}>Margem de {fmtNum(dre.margem, 1)}% · {cen.nome} · {fmtNum(pesoRealT(S), 1)} t a bordo agora</div>
          </div>
          <div className="big-number" style={{ color: dre.lucro >= 0 ? '#34d399' : '#fca5a5' }}>{fmtBRL(dre.lucro)}</div>
        </div>
        {pendentesFrete.length > 0 && <p className="hint">{pendentesFrete.length} volume(s) ainda no porto não entram na receita até embarcarem.</p>}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">💸 Recebimentos da viagem (baixa manual)</h3>
        <div className="grid grid-kpi">
          <div><div className="kpi-label">Já recebido</div><div className="kpi-value" style={{ fontSize: 26, color: 'var(--emerald)' }}>{fmtBRL(receb.recebido)}</div></div>
          <div><div className="kpi-label">A receber</div><div className="kpi-value" style={{ fontSize: 26 }}>{fmtBRL(receb.aReceber)}</div>
            <div className="kpi-sub">{receb.pendentes} cobrança(s) pendente(s)</div></div>
        </div>
        <p className="hint">O Pix é estático (chave do dono em Configurações), sem provedor: o app gera o QR/copia-e-cola, mas quem confirma o crédito e dá a baixa é você. O DRE acima não muda — aqui é o caixa de verdade.</p>
        {pendentes.length > 0 && (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Cobrança pendente</th><th>Valor</th><th></th></tr></thead>
              <tbody>{pendentes.slice(0, 30).map((i) => (
                <tr key={i.tipo + i.id}>
                  <td>{i.descricao}</td>
                  <td><b>{fmtBRL(i.valor)}</b></td>
                  <td className="acoes">
                    <button className="mini" onClick={() => setCobrando(i)}>💸 Cobrar Pix</button>
                    <button className="mini" onClick={() => baixar(i, 'dinheiro')}>Baixa dinheiro</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
            {pendentes.length > 30 && <p className="hint">Mostrando 30 de {pendentes.length} pendências — cobre as demais nas telas Volumes e Passagens.</p>}
          </div>
        )}
        {cobrando && (
          <CobrarPixModal S={S} podeBaixar avisar={p.avisar} aoFechar={() => setCobrando(null)}
            cobranca={{ titulo: cobrando.descricao, valor: cobrando.valor, txid: cobrando.id }}
            aoBaixar={(forma) => baixar(cobrando, forma)} />
        )}
        <div className="botoes">
          <button className="btn btn-linha" onClick={() => csvManifestoCargas(S)}>⬇️ Manifesto de cargas (Excel)</button>
          <button className="btn btn-linha" onClick={() => csvPassageiros(S)}>⬇️ Lista de passageiros (Excel)</button>
          <button className="btn btn-linha" onClick={() => imprimir('pagina')}>🖨️ Imprimir DRE</button>
        </div>
      </div>
    </section>
  );
}

/* ================= Histórico e fechamento ================= */
export function Historico(p: ModProps) {
  const { S } = p;
  const pode = p.pode('historico');
  const financeiro = podeVerFinanceiro(p.papel); // lucro/receita só para quem vê o DRE
  const [confirmando, setConfirmando] = useState(false);
  const atual = resumir(S);
  const h = S.historico;
  const maxAbs = Math.max(1, ...h.map((v) => Math.abs(v.lucro)), Math.abs(atual.lucro));
  const porCenario = (['cheia', 'vazante', 'seca'] as Cenario[]).map((c) => {
    const vs = h.filter((v) => v.cenario === c);
    const media = (f: (v: typeof h[number]) => number) => (vs.length ? vs.reduce((a, v) => a + f(v), 0) / vs.length : 0);
    return { c, n: vs.length, lucro: media((v) => v.lucro), margem: media((v) => v.margem), ocup: media((v) => v.ocupacao), litros: media((v) => v.litros) };
  }).filter((x) => x.n > 0);
  const naoEntregues = cargasAtivas(S).filter((c) => c.status === 'embarcado').length;

  // Backup automático ANTES de fechar: snapshot completo neste aparelho
  // (últimos 3 fechamentos; ver Configurações > Backup e dados). Se não
  // couber, não fecha em silêncio: oferece baixar o backup e só fecha com
  // o dono confirmando.
  const fecharComSnapshot = () => {
    const r = salvarSnapshotFechamento(p.empresaId, S);
    if (!r.ok) {
      const baixarEFechar = confirm(
        'Não consegui guardar o backup automático neste aparelho (memória cheia?).\n\n'
        + 'OK = baixar o backup completo agora e fechar mesmo assim.\n'
        + 'Cancelar = não fechar, para você liberar espaço ou baixar o backup em Configurações.',
      );
      if (!baixarEFechar) return;
      backupJSON(S);
    }
    p.atualizar((s) => fecharViagem(s));
    setConfirmando(false);
    p.avisar(
      r.ok
        ? `Viagem fechada. Backup automático guardado neste aparelho${r.snapshot.semFotos ? ' (sem as fotos dos canhotos, por falta de espaço)' : ''} — últimos ${r.total} fechamento(s) em Configurações > Backup e dados.`
        : 'Viagem fechada e backup baixado. Guarde o arquivo em lugar seguro.',
      'ok',
    );
    p.irPara('painel');
  };

  return (
    <section className="module active">
      <Cabecalho titulo="Histórico e Fechamento de Viagem">
        Feche a viagem para guardar o resultado e abrir a próxima. O histórico mostra o que cada estação e cada viagem deram de verdade.
      </Cabecalho>
      <Nota curto="com 3 ou 4 viagens fechadas já dá para ver a diferença real de margem entre cheia e seca." longo="histórico por estação é a base para precificar frete, negociar diesel e pedir crédito." />

      <div className="card">
        <h3 className="card-t">💰 Viagem atual: {S.viagemNome}</h3>
        <div className="grid grid-kpi">
          {financeiro && <div><div className="kpi-label">Receita</div><div className="kpi-value" style={{ fontSize: 24 }}>{fmtBRL(atual.receita)}</div></div>}
          {financeiro && <div><div className="kpi-label">Lucro</div><div className="kpi-value" style={{ fontSize: 24, color: atual.lucro >= 0 ? 'var(--emerald)' : 'var(--coral)' }}>{fmtBRL(atual.lucro)}</div></div>}
          <div><div className="kpi-label">Volumes / entregues</div><div className="kpi-value" style={{ fontSize: 24 }}>{atual.volumes} / {atual.entregues}</div></div>
          <div><div className="kpi-label">Passageiros</div><div className="kpi-value" style={{ fontSize: 24 }}>{atual.passageiros}</div></div>
        </div>
        {pode ? (
          !confirmando ? (
            <button className="btn btn-primario" style={{ marginTop: 14 }} onClick={() => setConfirmando(true)}>Fechar esta viagem</button>
          ) : (
            <div className="alert alert-warn" style={{ marginTop: 14, flexDirection: 'column' }}>
              <span><b>Confirmar fechamento?</b> O resultado vai para o histórico; passagens e volumes entregues saem da tela; volumes ainda no porto passam para a próxima viagem.
                {naoEntregues > 0 && <> <b>Atenção: {naoEntregues} volume(s) ainda a bordo sem baixa.</b></>}
                {' '}Antes de fechar, um <b>backup automático</b> completo é guardado neste aparelho (últimos 3 fechamentos, em Configurações &gt; Backup e dados). Recomendado: baixe também o manifesto.</span>
              <div className="botoes">
                <button className="btn btn-linha" onClick={() => csvManifestoCargas(S)}>⬇️ Manifesto</button>
                <button className="btn btn-linha" onClick={() => csvPassageiros(S)}>⬇️ Passageiros</button>
                <button className="btn btn-primario" onClick={fecharComSnapshot}>✅ Fechar e abrir a próxima</button>
                <button className="btn btn-linha" onClick={() => setConfirmando(false)}>Cancelar</button>
              </div>
            </div>
          )
        ) : <p className="hint">Só o dono fecha a viagem.</p>}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="linha-entre">
          <h3 className="card-t" style={{ margin: 0 }}>{financeiro ? '📈 Lucro por viagem' : '📈 Viagens'}</h3>
          {financeiro && h.length > 0 && <button className="mini" onClick={() => csvHistorico(h)}>⬇️ Excel</button>}
        </div>
        {[{ ...atual, nome: `${atual.nome} (em andamento)` }, ...h].map((v) => (
          <div className="dre-row" key={v.id + v.nome}>
            <span>{v.nome}<br /><span className="hint">{S.config.cenarios[v.cenario]?.nome ?? v.cenario} · {new Date(v.fechadaEm).toLocaleDateString('pt-BR')}</span></span>
            {financeiro
              ? <><div className="dre-bar"><i style={{ width: (Math.abs(v.lucro) / maxAbs) * 100 + '%', background: v.lucro >= 0 ? 'var(--emerald)' : 'var(--coral)' }} /></div>
                <span className="dre-val">{fmtBRL(v.lucro)}<br /><span className="hint">{fmtNum(v.margem, 1)}%</span></span></>
              : <span className="hint">{v.volumes} volumes · {v.passageiros} passageiros · {fmtNum(v.ocupacao)}% de ocupação</span>}
          </div>
        ))}
        {!h.length && <p className="hint">Nenhuma viagem fechada ainda.</p>}
      </div>

      {porCenario.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3 className="card-t">🌊 Média por estação do rio</h3>
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Cenário</th><th>Viagens</th>{financeiro && <><th>Lucro médio</th><th>Margem</th></>}<th>Ocupação</th><th>Diesel</th></tr></thead>
              <tbody>{porCenario.map((x) => (
                <tr key={x.c}><td>{S.config.cenarios[x.c].nome}</td><td>{x.n}</td>{financeiro && <><td><b>{fmtBRL(x.lucro)}</b></td><td>{fmtNum(x.margem, 1)}%</td></>}<td>{fmtNum(x.ocup)}%</td><td>{fmtNum(x.litros)} L</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
