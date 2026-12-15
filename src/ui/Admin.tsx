import { useCallback, useEffect, useState } from 'react';
import { backupJSON, backupSnapshotJSON, lerBackup } from '../lib/arquivos';
import { estadoParaRestaurar, listarSnapshots, removerSnapshot } from '../lib/snapshots';
import {
  CORES, PAPEIS, PRODUTOS_PADRAO, STATUS_LABEL, cargasAtivas, catalogoProdutos, fmtBRL, fmtDataHora,
  fmtNum, previsoes, seed,
  type Cenario, type Config, type Destino, type Estado, type Papel, type ProdutoPadrao,
  type StatusVolume, type TipoCarga,
} from '../lib/domain';
import { tipoChavePix, validarDadosPix } from '../lib/pix';
import { URL_PORTO_MANAUS } from '../lib/rio';
import { supabase, traduzErro, type Perfil } from '../lib/supabase';
import { Cabecalho, CampoNum, agora, type ModProps } from './comum';

/* ================= Configurações (Dono) ================= */
export function Configuracoes(p: ModProps & { substituir: (s: Estado) => void }) {
  const { S } = p;
  const pode = p.pode('config');
  const [snapshots, setSnapshots] = useState(() => listarSnapshots(p.empresaId));
  const c = S.config;
  const set = (fn: (c: Config) => Config) => pode && p.atualizar((s) => ({ ...s, config: { ...fn(s.config), atualizadoEm: agora() } }));
  const emUso = (nome: string) => S.cargas.some((x) => !x.removido && x.destino === nome) || S.passagens.some((x) => x.status !== 'cancelada' && (x.destino === nome || x.origem === nome));

  const setDestino = (i: number, patch: Partial<Destino>) => {
    if (!pode) return;
    const antigo = c.destinos[i].nome;
    p.atualizar((s) => {
      const destinos = s.config.destinos.map((d, j) => (j === i ? { ...d, ...patch } : d));
      const novoNome = patch.nome;
      const ren = <T extends { atualizadoEm: number }>(x: T, campos: (keyof T)[]) => {
        if (novoNome == null || novoNome === antigo) return x;
        let mud = false;
        const y = { ...x };
        for (const k of campos) if (y[k] === (antigo as unknown)) { (y[k] as unknown) = novoNome; mud = true; }
        return mud ? { ...y, atualizadoEm: agora() } : x;
      };
      return {
        ...s,
        config: { ...s.config, destinos, atualizadoEm: agora() },
        cargas: s.cargas.map((x) => ren(x, ['destino'])),
        passagens: s.passagens.map((x) => ren(x, ['destino', 'origem'])),
      };
    });
  };
  const produtos = catalogoProdutos(c);
  const setProduto = (i: number, patch: Partial<ProdutoPadrao>) =>
    set((cf) => ({ ...cf, produtos: catalogoProdutos(cf).map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const mover = (i: number, d: -1 | 1) => set((cf) => {
    const ds = [...cf.destinos];
    const j = i + d;
    if (j < 0 || j >= ds.length) return cf;
    [ds[i], ds[j]] = [ds[j], ds[i]];
    return { ...cf, destinos: ds };
  });

  return (
    <section className="module active">
      <Cabecalho titulo="Configurações da Operação">
        Os números da <b>sua</b> embarcação e da <b>sua</b> rota. Tudo no sistema (frete, calado, consumo, DRE, previsão de chegada) é calculado a partir daqui.
      </Cabecalho>
      {!pode && <div className="alert alert-warn">Só o dono altera as configurações.</div>}

      <div className="card">
        <h3 className="card-t">🚢 Empresa e embarcação</h3>
        <div className="form-grid tres">
          <label>Empresa<input value={c.empresa} disabled={!pode} onChange={(e) => set((cf) => ({ ...cf, empresa: e.target.value }))} /></label>
          <label>Embarcação<input value={c.embarcacao} disabled={!pode} onChange={(e) => set((cf) => ({ ...cf, embarcacao: e.target.value }))} /></label>
          <label>Porto de origem<input value={c.origem} disabled={!pode} onChange={(e) => {
            const v = e.target.value;
            const antigo = c.origem;
            pode && p.atualizar((s) => ({ ...s, config: { ...s.config, origem: v, atualizadoEm: agora() }, passagens: s.passagens.map((x) => (x.origem === antigo ? { ...x, origem: v, atualizadoEm: agora() } : x)) }));
          }} /></label>
          <label>Capacidade do porão (m³)<CampoNum valor={c.capM3} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, capM3: Math.max(v ?? 1, 1) }))} /></label>
          <label>Lotação de passageiros<CampoNum valor={c.capPassageiros} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, capPassageiros: Math.max(Math.round(v ?? 0), 0) }))} /></label>
          <label>Descida leva (% do tempo de subida)<CampoNum valor={Math.round(c.horasDescendoFator * 100)} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, horasDescendoFator: Math.max((v ?? 65) / 100, 0.1) }))} /></label>
        </div>
        <p className="hint">Use a lotação autorizada pela Capitania dos Portos no documento da embarcação.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🗺️ Rota, tempos e tarifas (na ordem das paradas)</h3>
        <div className="tabela-rolagem">
          <table className="tabela-edicao">
            <thead><tr><th>Parada</th><th>Horas desde {c.origem}</th><th>Frete R$/kg</th><th>Frete R$/m³</th><th>Rede R$</th><th>Camarote R$</th><th></th></tr></thead>
            <tbody>{c.destinos.map((d, i) => (
              <tr key={i}>
                <td><span className="ponto" style={{ background: d.cor }} /><input value={d.nome} disabled={!pode} onChange={(e) => setDestino(i, { nome: e.target.value })} /></td>
                <td><CampoNum valor={d.horas} desabilitado={!pode} aoMudar={(v) => setDestino(i, { horas: v ?? 0 })} /></td>
                <td><CampoNum valor={d.freteKg} passo={0.05} desabilitado={!pode} aoMudar={(v) => setDestino(i, { freteKg: v ?? 0 })} /></td>
                <td><CampoNum valor={d.freteM3} passo={5} desabilitado={!pode} aoMudar={(v) => setDestino(i, { freteM3: v ?? 0 })} /></td>
                <td><CampoNum valor={d.rede} passo={5} desabilitado={!pode} aoMudar={(v) => setDestino(i, { rede: v ?? 0 })} /></td>
                <td><CampoNum valor={d.camarote} passo={5} desabilitado={!pode} aoMudar={(v) => setDestino(i, { camarote: v ?? 0 })} /></td>
                <td className="acoes">
                  <button className="mini" disabled={!pode || i === 0} onClick={() => mover(i, -1)}>↑</button>
                  <button className="mini" disabled={!pode || i === c.destinos.length - 1} onClick={() => mover(i, 1)}>↓</button>
                  <button className="mini perigo" disabled={!pode || c.destinos.length <= 1} onClick={() => {
                    if (emUso(d.nome)) { p.avisar(`${d.nome} tem volumes ou passagens nesta viagem. Remova depois de fechar a viagem.`, 'warn'); return; }
                    set((cf) => ({ ...cf, destinos: cf.destinos.filter((_, j) => j !== i) }));
                  }}>✕</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <button className="btn btn-linha" disabled={!pode} style={{ marginTop: 10 }} onClick={() => set((cf) => ({
          ...cf, destinos: [...cf.destinos, { nome: `Parada ${cf.destinos.length + 1}`, cor: CORES[cf.destinos.length % CORES.length], freteKg: 2, freteM3: 500, horas: (cf.destinos.at(-1)?.horas ?? 0) + 12, rede: 200, camarote: 500 }],
        }))}>+ Adicionar parada</button>
        <p className="hint">Preço da passagem entre duas paradas = tarifa do destino menos a tarifa da parada de embarque. Renomear uma parada atualiza os volumes e passagens desta viagem.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">📦 Catálogo de produtos (recebimento em lote e NF-e)</h3>
        <p className="hint" style={{ margin: '0 0 12px' }}>
          Peso e cubagem típicos por unidade dos produtos que você mais recebe. Vale no recebimento em lote e no
          casamento dos itens da NF-e (pelas palavras-chave). Fica salvo na configuração da empresa — só o dono altera.
          O <b>teto</b> é a quantidade acima da qual o recebimento pede confirmação (erro de digitação, ex.: 4.000 sacas);
          acima do dobro do teto, o recebimento é bloqueado.
        </p>
        <div className="tabela-rolagem">
          <table className="tabela-edicao">
            <thead><tr><th>Produto</th><th>Unidade</th><th>Peso/un (kg)</th><th>Cubagem/un (m³)</th><th>Tipo</th><th>Palavras-chave (NF-e)</th><th>Teto qtd</th><th></th></tr></thead>
            <tbody>{produtos.map((prod, i) => (
              <tr key={prod.id}>
                <td><input value={prod.nome} disabled={!pode} onChange={(e) => setProduto(i, { nome: e.target.value })} /></td>
                <td><input value={prod.unidade} disabled={!pode} style={{ width: 90 }} onChange={(e) => setProduto(i, { unidade: e.target.value })} /></td>
                <td><CampoNum valor={prod.pesoKg} passo={0.5} desabilitado={!pode} aoMudar={(v) => setProduto(i, { pesoKg: Math.max(v ?? 0, 0) })} /></td>
                <td><CampoNum valor={prod.m3} passo={0.001} desabilitado={!pode} aoMudar={(v) => setProduto(i, { m3: Math.max(v ?? 0, 0) })} /></td>
                <td>
                  <select value={prod.tipo} disabled={!pode} onChange={(e) => setProduto(i, { tipo: e.target.value as TipoCarga })}>
                    <option value="caixa">Caixa</option><option value="fardo">Fardo</option>
                    <option value="pesada">Pesada</option><option value="frágil">Frágil</option>
                  </select>
                </td>
                <td>
                  <input defaultValue={prod.palavrasChave.join(', ')} disabled={!pode} placeholder="ex.: cimento, cp-ii"
                    key={`${prod.id}-${prod.palavrasChave.join(',')}`}
                    onBlur={(e) => setProduto(i, { palavrasChave: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
                </td>
                <td><CampoNum valor={prod.tetoQuantidade ?? null} desabilitado={!pode} placeholder="padrão" aoMudar={(v) => setProduto(i, { tetoQuantidade: v && v > 0 ? v : undefined })} /></td>
                <td className="acoes">
                  <button className="mini perigo" disabled={!pode || prod.id === 'outro'} title={prod.id === 'outro' ? 'O item "outro" não pode ser removido' : 'Remover produto'}
                    onClick={() => { if (confirm(`Remover "${prod.nome}" do catálogo? Lotes já recebidos não mudam.`)) set((cf) => ({ ...cf, produtos: catalogoProdutos(cf).filter((_, j) => j !== i) })); }}>✕</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="botoes" style={{ marginTop: 10 }}>
          <button className="btn btn-linha" disabled={!pode} onClick={() => set((cf) => ({
            ...cf,
            produtos: [...catalogoProdutos(cf).filter((x) => x.id !== 'outro'),
              { id: `produto-${Date.now().toString(36)}`, nome: 'Novo produto', unidade: 'unidades', pesoKg: 10, m3: 0.05, tipo: 'caixa' as TipoCarga, palavrasChave: [] },
              ...catalogoProdutos(cf).filter((x) => x.id === 'outro')],
          }))}>+ Adicionar produto</button>
          <button className="btn btn-linha" disabled={!pode} onClick={() => {
            if (confirm('Voltar ao catálogo padrão de fábrica? Suas edições do catálogo serão perdidas.')) {
              set((cf) => ({ ...cf, produtos: PRODUTOS_PADRAO.map((x) => ({ ...x, palavrasChave: [...x.palavrasChave] })) }));
            }
          }}>↺ Restaurar catálogo padrão</button>
        </div>
        <div className="form-grid tres" style={{ marginTop: 12 }}>
          <label>Alerta de quantidade (produto sem teto próprio)
            <CampoNum valor={c.limiteQuantidadeLote ?? 1000} desabilitado={!pode}
              aoMudar={(v) => set((cf) => ({ ...cf, limiteQuantidadeLote: Math.max(Math.round(v ?? 1000), 1) }))} />
          </label>
        </div>
        <p className="hint">Palavras-chave casam com o nome do item da NF-e sem acento/caixa (ex.: "acucar" casa "SACA DE AÇÚCAR"). O item "Outro produto" pede peso/cubagem por unidade na hora do recebimento.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🧾 Custos fixos por viagem</h3>
        {c.custosFixos.map((x, i) => (
          <div className="linha-custo" key={i}>
            <input value={x.nome} disabled={!pode} onChange={(e) => set((cf) => ({ ...cf, custosFixos: cf.custosFixos.map((y, j) => (j === i ? { ...y, nome: e.target.value } : y)) }))} />
            <CampoNum valor={x.valor} passo={50} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, custosFixos: cf.custosFixos.map((y, j) => (j === i ? { ...y, valor: v ?? 0 } : y)) }))} />
            <button className="mini perigo" disabled={!pode} onClick={() => set((cf) => ({ ...cf, custosFixos: cf.custosFixos.filter((_, j) => j !== i) }))}>✕</button>
          </div>
        ))}
        <button className="btn btn-linha" disabled={!pode} onClick={() => set((cf) => ({ ...cf, custosFixos: [...cf.custosFixos, { nome: 'Novo custo', valor: 0 }] }))}>+ Adicionar custo</button>
        <p className="hint">Total fixo: <b>{fmtBRL(c.custosFixos.reduce((a, x) => a + x.valor, 0))}</b> por viagem. O diesel é calculado à parte.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🌊 Cenários do rio</h3>
        <div className="tabela-rolagem">
          <table className="tabela-edicao">
            <thead><tr><th>Cenário</th><th>Régua de referência (m)</th><th>Limite de carga (t)</th><th>Taxa de seca (%)</th><th>Transbordo?</th></tr></thead>
            <tbody>{(['cheia', 'vazante', 'seca'] as Cenario[]).map((k) => {
              const cn = c.cenarios[k];
              const up = (patch: Partial<typeof cn>) => set((cf) => ({ ...cf, cenarios: { ...cf.cenarios, [k]: { ...cf.cenarios[k], ...patch } } }));
              return (
                <tr key={k}>
                  <td><input value={cn.nome} disabled={!pode} onChange={(e) => up({ nome: e.target.value })} /></td>
                  <td><CampoNum valor={cn.regua} passo={0.1} desabilitado={!pode} aoMudar={(v) => up({ regua: v ?? 0 })} /></td>
                  <td><CampoNum valor={cn.limiteT} desabilitado={!pode} aoMudar={(v) => up({ limiteT: v ?? 0 })} /></td>
                  <td><CampoNum valor={Math.round(cn.taxaSeca * 1000) / 10} passo={0.5} desabilitado={!pode} aoMudar={(v) => up({ taxaSeca: (v ?? 0) / 100 })} /></td>
                  <td><input type="checkbox" checked={cn.transbordo} disabled={!pode} onChange={(e) => up({ transbordo: e.target.checked })} /></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <div className="form-grid tres" style={{ marginTop: 12 }}>
          <label>Cheia a partir de (m)<CampoNum valor={c.limiarRegua.cheia} passo={0.1} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, limiarRegua: { ...cf.limiarRegua, cheia: v ?? 0 } }))} /></label>
          <label>Seca abaixo de (m)<CampoNum valor={c.limiarRegua.seca} passo={0.1} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, limiarRegua: { ...cf.limiarRegua, seca: v ?? 0 } }))} /></label>
          <label>Custo do transbordo (R$)<CampoNum valor={c.custoTransbordo} passo={100} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, custoTransbordo: v ?? 0 }))} /></label>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">⛽ Consumo e metas</h3>
        <div className="form-grid tres">
          <label>Consumo subindo a {fmtNum(1200)} RPM, vazia (L/h)<CampoNum valor={c.consumoBase.subindo} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, consumoBase: { ...cf.consumoBase, subindo: v ?? 0 } }))} /></label>
          <label>Consumo descendo a {fmtNum(1200)} RPM, vazia (L/h)<CampoNum valor={c.consumoBase.descendo} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, consumoBase: { ...cf.consumoBase, descendo: v ?? 0 } }))} /></label>
          <label>Rotação econômica (RPM)<CampoNum valor={c.rpmMeta} passo={25} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, rpmMeta: v ?? 1200 }))} /></label>
          <label>Meta de ocupação (%)<CampoNum valor={c.metas.ocupacao} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, metas: { ...cf.metas, ocupacao: v ?? 0 } }))} /></label>
          <label>Meta de consumo (L/h)<CampoNum valor={c.metas.lh} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, metas: { ...cf.metas, lh: v ?? 0 } }))} /></label>
          <label>Meta de lucro por viagem (R$)<CampoNum valor={c.metas.lucro} passo={500} desabilitado={!pode} aoMudar={(v) => set((cf) => ({ ...cf, metas: { ...cf.metas, lucro: v ?? 0 } }))} /></label>
        </div>
        <p className="hint">Depois de 2 ou 3 viagens com horímetro e litros registrados, ajuste o consumo base para a curva real da embarcação.</p>
      </div>


      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">💸 Pix (recebimento de fretes e passagens)</h3>
        <div className="form-grid tres">
          <label>Chave Pix do dono<input value={c.pix.chave} disabled={!pode} placeholder="CPF/CNPJ, e-mail, +55DDDnumero ou aleatória"
            onChange={(e) => set((cf) => ({ ...cf, pix: { ...cf.pix, chave: e.target.value } }))} /></label>
          <label>Nome do recebedor (como na conta)<input value={c.pix.nome} disabled={!pode} placeholder="ex.: Navegação Exemplo LTDA"
            onChange={(e) => set((cf) => ({ ...cf, pix: { ...cf.pix, nome: e.target.value } }))} /></label>
          <label>Cidade<input value={c.pix.cidade} disabled={!pode}
            onChange={(e) => set((cf) => ({ ...cf, pix: { ...cf.pix, cidade: e.target.value } }))} /></label>
        </div>
        {c.pix.chave.trim() === '' ? (
          <p className="hint">Sem chave, os botões de cobrança Pix ficam desligados (a baixa em dinheiro continua). Com a chave, o app gera QR Code e copia-e-cola do valor exato de cada frete/passagem.</p>
        ) : validarDadosPix(c.pix).ok ? (
          <p className="hint">✅ Chave reconhecida ({tipoChavePix(c.pix.chave)}). Pix estático, sem provedor: o dinheiro cai direto na sua conta e a baixa é manual (confira o crédito e toque em “dar baixa”). A chave fica visível para a equipe logada — é chave de <b>recebimento</b>, quem tiver não consegue sacar.</p>
        ) : (
          <div className="alert alert-warn" style={{ marginTop: 10 }}>⚠️ {validarDadosPix(c.pix).erros.join(' ')}</div>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">🌊 Nível do rio (cota automática)</h3>
        <div className="form-grid">
          <label>Fonte da cota
            <select value={c.rio.fonte} disabled={!pode}
              onChange={(e) => set((cf) => ({ ...cf, rio: { ...cf.rio, fonte: e.target.value as Config['rio']['fonte'] } }))}>
              <option value="manual">Manual (régua do dia digitada)</option>
              <option value="porto-manaus">Porto de Manaus — leitura direta da página</option>
              <option value="proxy">Proxy próprio (Edge Function) — recomendado</option>
            </select>
          </label>
          {c.rio.fonte === 'proxy' && (
            <label>URL do proxy<input value={c.rio.urlProxy} disabled={!pode} placeholder="https://SEU-PROJETO.supabase.co/functions/v1/cota-rio"
              onChange={(e) => set((cf) => ({ ...cf, rio: { ...cf.rio, urlProxy: e.target.value } }))} /></label>
          )}
        </div>
        <p className="hint">
          A cota oficial diária sai na página do <a href={URL_PORTO_MANAUS} target="_blank" rel="noreferrer">Porto de Manaus</a> (tabela HTML, sem API);
          a leitura direta pode ser bloqueada pelo navegador (CORS). A API da ANA/HidroWeb exige credencial pedida por e-mail, que não pode ir num app
          público — o caminho confiável é um proxy seu (ex.: Supabase Edge Function) guardando a credencial e devolvendo a cota.
          Mesmo com fonte automática, a régua só muda quando alguém confirma na tela Rio &amp; Seca, e a digitação manual continua valendo.
        </p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-t">💾 Backup e dados</h3>
        <div className="botoes">
          <button className="btn btn-linha" onClick={() => backupJSON(S)}>⬇️ Baixar backup completo</button>
          {pode && (
            <label className="btn btn-linha arquivo">⬆️ Restaurar backup
              <input type="file" accept="application/json,.json" onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const novo = await lerBackup(f);
                  if (confirm('Substituir os dados atuais pelos do backup? (Os dados atuais serão perdidos.)')) { p.substituir(novo); p.avisar('Backup restaurado.', 'ok'); }
                } catch (err) { p.avisar(err instanceof Error ? err.message : 'Arquivo inválido.', 'bad'); }
              }} />
            </label>
          )}
          {pode && (
            <button className="btn btn-linha perigo" onClick={() => {
              if (confirm(p.online ? 'Carregar os dados de DEMONSTRAÇÃO na empresa? Isso substitui a viagem atual de todos os usuários.' : 'Voltar aos dados de demonstração? As alterações deste aparelho serão apagadas.')) {
                p.substituir({ ...seed(), config: { ...seed().config, empresa: c.empresa, atualizadoEm: agora() } });
                p.avisar('Dados de demonstração carregados.', 'ok');
              }
            }}>↺ Carregar demonstração</button>
          )}
        </div>
        <h4 style={{ margin: '16px 0 8px' }}>🕘 Backups automáticos de fechamento (neste aparelho)</h4>
        {snapshots.length ? snapshots.map((snap) => (
          <div className="linha-entre" key={snap.id} style={{ gap: 8, flexWrap: 'wrap', padding: '6px 0' }}>
            <span><b>{snap.viagemNome}</b> · {fmtDataHora(snap.criadoEm)}
              <span className="hint"> · {snap.estado.cargas.length} volumes · {snap.estado.passagens.length} passagens{snap.semFotos ? ' · sem fotos dos canhotos (faltou espaço)' : ''}</span>
            </span>
            <span className="botoes" style={{ margin: 0 }}>
              <button className="mini" onClick={() => backupSnapshotJSON(snap)}>⬇️ Baixar</button>
              {pode && (
                <button className="mini" onClick={() => {
                  if (confirm(`Reabrir "${snap.viagemNome}" a partir do backup de fechamento?\n\nA viagem atual é substituída pela do backup (o histórico das viagens já fechadas é mantido). Se a viagem atual tiver dados importantes, baixe o backup completo antes.`)) {
                    p.substituir(estadoParaRestaurar(snap, S.historico));
                    p.avisar(`"${snap.viagemNome}" reaberta a partir do backup de fechamento.`, 'ok');
                  }
                }}>↩️ Restaurar</button>
              )}
              {pode && (
                <button className="mini" onClick={() => {
                  if (confirm(`Apagar o backup automático de "${snap.viagemNome}" deste aparelho?`)) {
                    setSnapshots(removerSnapshot(p.empresaId, snap.id));
                  }
                }}>🗑️ Apagar</button>
              )}
            </span>
          </div>
        )) : <p className="hint">Nenhum ainda. Ao fechar uma viagem, um backup completo é guardado aqui automaticamente (últimos 3 fechamentos, por até 180 dias).</p>}
        <p className="hint">O backup automático fica só neste aparelho: baixe o arquivo para guardar fora do celular. {p.online ? 'Os dados ficam no banco da empresa e também neste aparelho (funciona sem sinal).' : 'Modo demonstração: os dados ficam só neste aparelho. Baixe backups com frequência.'}</p>
      </div>
    </section>
  );
}

/* ================= Equipe (Dono, com login) ================= */
interface Convite { codigo: string; papel: Papel; usado_por: string | null; criado_em: string; expira_em?: string | null; revogado_em?: string | null }
const PAPEIS_CONVIDAVEIS = (Object.keys(PAPEIS) as Papel[]).filter((k) => k !== 'dono');

export function Equipe(p: ModProps & { perfilId: string | null }) {
  const [membros, setMembros] = useState<Perfil[]>([]);
  const [convites, setConvites] = useState<Convite[]>([]);
  const [papel, setPapel] = useState<Papel>('conferente');
  const [novo, setNovo] = useState<Convite | null>(null);
  const [carregando, setCarregando] = useState(false);
  const pode = p.pode('equipe');

  const carregar = useCallback(async () => {
    if (!supabase) return;
    setCarregando(true);
    try {
      // Só o dono chega nesta tela e, após a migração de segurança, só ele lê
      // a equipe inteira (e-mails incluídos); os demais só leem o próprio perfil.
      const m = await supabase.from('perfis').select('id,empresa_id,nome,email,papel,ativo').order('criado_em');
      if (m.error) throw m.error;
      setMembros(m.data as Perfil[]);
      // expira_em/revogado_em chegam com a migração de convites; sem ela, lê o formato antigo
      let c = await supabase.from('convites').select('codigo,papel,usado_por,criado_em,expira_em,revogado_em').order('criado_em', { ascending: false });
      if (c.error) c = await supabase.from('convites').select('codigo,papel,usado_por,criado_em').order('criado_em', { ascending: false }) as typeof c;
      setConvites((c.data ?? []) as Convite[]);
    } catch (e) { p.avisar(traduzErro(e), 'bad'); } finally { setCarregando(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (!p.online || !supabase) {
    return (
      <section className="module active">
        <Cabecalho titulo="Equipe" />
        <div className="card">No modo demonstração não há login. Entre com uma conta para convidar comandante, conferente e bilheteiro.</div>
      </section>
    );
  }

  const link = (cod: string) => `${location.origin}${location.pathname}?convite=${cod}`;
  const texto = (cv: Convite) => `Você foi convidado para o NavegaGestão como ${PAPEIS[cv.papel].nome}. Abra ${link(cv.codigo)} , crie sua conta e use o código ${cv.codigo}.`;

  return (
    <section className="module active">
      <Cabecalho titulo="Equipe e Acessos">
        Cada pessoa entra com <b>login próprio</b> e só vê o que a função dela usa. Gere um convite, mande pelo WhatsApp e pronto.
      </Cabecalho>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', alignItems: 'start' }}>
        <div className="card">
          <h3 className="card-t">✉️ Convidar pessoa</h3>
          <div className="form-grid"><label className="cheio">Função
            <select value={papel} onChange={(e) => setPapel(e.target.value as Papel)} disabled={!pode}>
              {PAPEIS_CONVIDAVEIS.map((k) => <option key={k} value={k}>{PAPEIS[k].ico} {PAPEIS[k].nome}</option>)}
            </select></label></div>
          <p className="hint">Convite não cria outro dono. O código vale para uma pessoa e expira em 7 dias (após a migração de convites no banco).</p>
          <button className="btn btn-primario" style={{ width: '100%', marginTop: 12 }} disabled={!pode} onClick={async () => {
            try {
              const { data, error } = await supabase!.rpc('criar_convite', { p_papel: papel });
              if (error) throw error;
              const cv = { codigo: data as string, papel, usado_por: null, criado_em: new Date().toISOString() };
              setNovo(cv);
              carregar();
            } catch (e) { p.avisar(traduzErro(e), 'bad'); }
          }}>Gerar convite</button>
          {novo && (
            <div className="convite">
              <div className="etq-codigo" style={{ fontSize: 28 }}>{novo.codigo}</div>
              <p className="hint">Para: {PAPEIS[novo.papel].nome}. Vale para uma pessoa, por 7 dias.</p>
              <div className="botoes">
                <a className="btn btn-primario" href={`https://wa.me/?text=${encodeURIComponent(texto(novo))}`} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
                <button className="btn btn-linha" onClick={() => { navigator.clipboard?.writeText(texto(novo)); p.avisar('Convite copiado.', 'ok'); }}>Copiar</button>
              </div>
            </div>
          )}
        </div>
        <div className="card">
          <div className="linha-entre"><h3 className="card-t" style={{ margin: 0 }}>👥 Pessoas ({membros.length})</h3><button className="mini" onClick={carregar}>{carregando ? '...' : '↻'}</button></div>
          <div className="tabela-rolagem"><table>
            <tbody>{membros.map((m) => (
              <tr key={m.id} className={m.ativo ? '' : 'riscado'}>
                <td><b>{m.nome}</b><br /><span className="hint">{m.email}</span></td>
                <td>
                  <select value={m.papel} disabled={!pode || m.id === p.perfilId} onChange={async (e) => {
                    const { error } = await supabase!.rpc('alterar_membro', { p_id: m.id, p_papel: e.target.value, p_ativo: m.ativo });
                    if (error) p.avisar(traduzErro(error), 'bad'); else carregar();
                  }}>
                    {(Object.keys(PAPEIS) as Papel[]).filter((k) => k !== 'dono' || m.papel === 'dono').map((k) => <option key={k} value={k}>{PAPEIS[k].nome}</option>)}
                  </select>
                </td>
                <td>{m.id !== p.perfilId && pode && (
                  <button className={`mini ${m.ativo ? 'perigo' : ''}`} onClick={async () => {
                    if (m.ativo && !confirm(`Bloquear o acesso de ${m.nome}?`)) return;
                    const { error } = await supabase!.rpc('alterar_membro', { p_id: m.id, p_papel: m.papel, p_ativo: !m.ativo });
                    if (error) p.avisar(traduzErro(error), 'bad'); else carregar();
                  }}>{m.ativo ? 'Bloquear' : 'Reativar'}</button>
                )}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {convites.some((c) => !c.usado_por && !c.revogado_em) && <>
            <h4 className="rotulo">Convites ainda não usados</h4>
            {convites.filter((c) => !c.usado_por && !c.revogado_em).map((c) => {
              const expirado = !!c.expira_em && new Date(c.expira_em).getTime() < agora();
              return (
                <div key={c.codigo} className="vs">
                  <span className="qr">{c.codigo}</span>
                  <span>{PAPEIS[c.papel].nome}{c.expira_em ? (expirado ? ' · expirado' : ` · expira ${fmtDataHora(new Date(c.expira_em))}`) : ''}</span>
                  {pode && 'expira_em' in c && (
                    <button className="mini perigo" onClick={async () => {
                      if (!confirm(`Revogar o convite ${c.codigo}? Quem tiver o código não conseguirá mais entrar.`)) return;
                      const { error } = await supabase!.rpc('revogar_convite', { p_codigo: c.codigo });
                      if (error) p.avisar(traduzErro(error), 'bad'); else { p.avisar('Convite revogado.', 'ok'); carregar(); }
                    }}>Revogar</button>
                  )}
                </div>
              );
            })}
          </>}
        </div>
      </div>
    </section>
  );
}

/* ================= Rastreio ================= */
interface ResultadoRastreio { codigo: string; mercadoria: string; destino: string; status: StatusVolume; empresa: string; recebido_por: string | null; entregue_em: number | null; viagem: string | null; saida: string | null }

export function Rastreio({ S, inicial }: { S: Estado | null; inicial?: string }) {
  const [cod, setCod] = useState(inicial ?? '');
  const [res, setRes] = useState<ResultadoRastreio | null | 'nada' | 'limite'>(null);
  const [buscando, setBuscando] = useState(false);

  const buscar = useCallback(async (codigo: string) => {
    const c = codigo.trim().toUpperCase();
    if (!c) return;
    setBuscando(true);
    try {
      if (supabase) {
        const { data, error } = await supabase.rpc('rastrear', { p_codigo: c });
        if (error) throw error;
        if (data?.length) { setRes(data[0] as ResultadoRastreio); return; }
      }
      const local = S ? cargasAtivas(S).find((x) => x.id.toUpperCase() === c) : null;
      if (local && S) {
        setRes({ codigo: local.id, mercadoria: local.nome, destino: local.destino, status: local.status, empresa: S.config.empresa, recebido_por: local.canhoto?.recebidoPor.split(' ')[0] ?? null, entregue_em: local.canhoto?.quando ?? null, viagem: S.viagemNome, saida: S.saida });
      } else setRes('nada');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setRes(/muitas tentativas/i.test(msg) ? 'limite' : 'nada');
    } finally { setBuscando(false); }
  }, [S]);

  useEffect(() => { if (inicial) buscar(inicial); }, [inicial, buscar]);

  const chegada = res && res !== 'nada' && res !== 'limite' && res.saida && S ? previsoes({ ...S, saida: res.saida }).find((x) => x.destino === res.destino) : null;

  return (
    <section className="module active">
      <Cabecalho titulo="Rastrear encomenda">Digite o código da etiqueta (ex.: NG-7K2P9Q4X8M). O cliente também pode rastrear pelo link, sem login.</Cabecalho>
      <div className="card">
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="scan-input" value={cod} onChange={(e) => setCod(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') buscar(cod); }} placeholder="Código da etiqueta" />
          <button className="btn btn-primario" onClick={() => buscar(cod)}>{buscando ? '...' : 'Rastrear'}</button>
        </div>
        {res === 'nada' && <div className="alert alert-warn" style={{ marginTop: 12 }}>Código não encontrado na viagem atual. Confira as letras e números da etiqueta.</div>}
        {res === 'limite' && <div className="alert alert-warn" style={{ marginTop: 12 }}>Muitas tentativas de rastreio seguidas. Aguarde um minuto e tente de novo.</div>}
        {res && res !== 'nada' && res !== 'limite' && (
          <div style={{ marginTop: 14 }}>
            <div className="kpi-label">{res.empresa}{res.viagem ? ` · ${res.viagem}` : ''}</div>
            <div className="kpi-value" style={{ fontSize: 26 }}>{STATUS_LABEL[res.status] ?? res.status}</div>
            <p><b>{res.mercadoria}</b> → {res.destino}</p>
            {res.status === 'entregue' && res.entregue_em && <p className="hint">Entregue em {new Date(res.entregue_em).toLocaleString('pt-BR')}{res.recebido_por ? ` para ${res.recebido_por}` : ''}.</p>}
            {res.status !== 'entregue' && chegada && <p className="hint">Chegada prevista em {res.destino}: <b>{fmtDataHora(chegada.chegada)}</b></p>}
            <p className="hint">Link para o cliente: {`${location.origin}${location.pathname}?rastreio=${res.codigo}`}</p>
          </div>
        )}
      </div>
    </section>
  );
}
