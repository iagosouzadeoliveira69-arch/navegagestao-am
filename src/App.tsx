import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { PAPEIS, podeEditar, rotaTexto, type ModuloId, type Papel } from './lib/domain';
import { useEstado, type StatusSync } from './lib/store';
import { bancoConfigurado, carregarPerfil, supabase, type Perfil } from './lib/supabase';
import { Login, PrimeiroAcesso } from './ui/Acesso';
import { Configuracoes, Equipe, Rastreio } from './ui/Admin';
import type { ModProps } from './ui/comum';
import { DRE, Historico } from './ui/Financeiro';
import { Combustivel, Seca } from './ui/Navegacao';
import { Estufagem, Painel, Recebimento, Volumes } from './ui/Operacao';
import { Passagens } from './ui/Passagens';

const MODULOS: { id: ModuloId; ico: string; nome: string }[] = [
  { id: 'painel', ico: '📊', nome: 'Painel' },
  { id: 'recebimento', ico: '🏷️', nome: 'Recebimento & Bipagem' },
  { id: 'estufagem', ico: '🧩', nome: 'Estufagem LIFO' },
  { id: 'volumes', ico: '📦', nome: 'Volumes & Entregas' },
  { id: 'passagens', ico: '🎟️', nome: 'Passagens' },
  { id: 'combustivel', ico: '⛽', nome: 'Combustível' },
  { id: 'seca', ico: '🏜️', nome: 'Rio & Seca' },
  { id: 'dre', ico: '💰', nome: 'DRE da Viagem' },
  { id: 'historico', ico: '📈', nome: 'Histórico' },
  { id: 'rastreio', ico: '🔎', nome: 'Rastrear' },
  { id: 'config', ico: '⚙️', nome: 'Configurações' },
  { id: 'equipe', ico: '👥', nome: 'Equipe' },
];

const STATUS_TXT: Record<StatusSync, [string, string]> = {
  local: ['🟡 Demonstração (só neste aparelho)', 'offline-pill'],
  sincronizado: ['🟢 Sincronizado', 'online-pill'],
  enviando: ['🔄 Enviando...', 'online-pill'],
  pendente: ['🔄 Salvando...', 'online-pill'],
  'sem-sinal': ['📴 Sem sinal — salvo no aparelho', 'offline-pill'],
  erro: ['⚠️ Erro ao sincronizar', 'offline-pill'],
};

const params = new URLSearchParams(location.search);
const conviteUrl = params.get('convite')?.toUpperCase() ?? null;
const rastreioUrl = params.get('rastreio')?.toUpperCase() ?? null;

function ler(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function gravar(k: string, v: string | null) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem armazenamento */ } }

export default function App() {
  const [demo, setDemo] = useState(() => !bancoConfigurado || ler('navegagestao-modo') === 'demo');
  const [sessao, setSessao] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [empresa, setEmpresa] = useState<string | null>(null);
  const [verificando, setVerificando] = useState(bancoConfigurado);
  const [erroPerfil, setErroPerfil] = useState('');

  const recarregarPerfil = useCallback(async () => {
    try {
      const r = await carregarPerfil();
      setPerfil(r.perfil);
      setEmpresa(r.empresa);
      setErroPerfil('');
      if (r.perfil) gravar('navegagestao-perfil', JSON.stringify(r));
    } catch {
      // sem sinal: usa o último perfil conhecido para continuar trabalhando offline
      const cache = ler('navegagestao-perfil');
      if (cache) { const r = JSON.parse(cache); setPerfil(r.perfil); setEmpresa(r.empresa); } else setErroPerfil('Sem conexão para carregar seu perfil. Conecte-se uma vez para começar.');
    } finally {
      setVerificando(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSessao(data.session);
      if (data.session) recarregarPerfil(); else setVerificando(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_ev, s) => {
      setSessao(s);
      if (s) { setVerificando(true); recarregarPerfil(); } else { setPerfil(null); setEmpresa(null); gravar('navegagestao-perfil', null); }
    });
    return () => data.subscription.unsubscribe();
  }, [recarregarPerfil]);

  if (rastreioUrl && !sessao && !demo) {
    return <div className="publico"><header><div className="logo"><div className="logo-mark">🚢</div><div><h1>NavegaGestão AM</h1><p>Rastreio de encomenda</p></div></div></header><main><Rastreio S={null} inicial={rastreioUrl} /></main></div>;
  }

  if (demo) {
    return <Sistema key="demo" empresaId={null} perfil={null} empresaNome={null} aoSair={() => { gravar('navegagestao-modo', null); setDemo(!bancoConfigurado); }} />;
  }
  if (verificando) return <div className="acesso"><div className="acesso-card" style={{ textAlign: 'center' }}>Carregando...</div></div>;
  if (!sessao) return <Login conviteUrl={conviteUrl} aoDemo={() => { gravar('navegagestao-modo', 'demo'); setDemo(true); }} />;
  if (erroPerfil) return <div className="acesso"><div className="acesso-card"><div className="alert alert-warn">{erroPerfil}</div><button className="btn btn-primario" style={{ marginTop: 12 }} onClick={recarregarPerfil}>Tentar de novo</button></div></div>;
  if (!perfil) return <PrimeiroAcesso email={sessao.user.email ?? ''} conviteUrl={conviteUrl} aoConcluir={recarregarPerfil} aoSair={() => supabase!.auth.signOut()} />;
  if (!perfil.ativo) return <div className="acesso"><div className="acesso-card"><div className="alert alert-bad">Seu acesso foi bloqueado pelo dono da empresa.</div><button className="link" onClick={() => supabase!.auth.signOut()}>Sair</button></div></div>;
  // key por empresa/modo: trocar de conta ou entrar na demonstração remonta o
  // sistema do zero, sem carregar o estado (nem o armazenamento) do modo anterior
  return <Sistema key={perfil.empresa_id} empresaId={perfil.empresa_id} perfil={perfil} empresaNome={empresa} aoSair={() => supabase!.auth.signOut()} />;
}

function Sistema({ empresaId, perfil, empresaNome, aoSair }: { empresaId: string | null; perfil: Perfil | null; empresaNome: string | null; aoSair: () => void }) {
  const online = empresaId !== null;
  const {
    S, atualizar, substituir, status, erro, limparErro, carregado, sincronizarAgora,
    conflitos, avisosSync, limparAvisosSync,
  } = useEstado(empresaId, empresaNome);
  const [papelDemo, setPapelDemo] = useState<Papel>(() => (ler('navegagestao-demo-papel') as Papel) || 'dono');
  const papel: Papel = perfil?.papel ?? papelDemo;
  const [modulo, setModulo] = useState<ModuloId>(rastreioUrl ? 'rastreio' : 'painel');
  const [consultoria, setConsultoria] = useState(() => ler('navegagestao-consultoria') === '1');
  const [toast, setToast] = useState<{ t: string; tipo: string; id: number } | null>(null);

  useEffect(() => { document.body.classList.toggle('consultoria', consultoria); gravar('navegagestao-consultoria', consultoria ? '1' : '0'); }, [consultoria]);
  useEffect(() => { if (!online) gravar('navegagestao-demo-papel', papelDemo); }, [papelDemo, online]);
  useEffect(() => { if (erro) { setToast({ t: erro, tipo: 'bad', id: Date.now() }); limparErro(); } }, [erro, limparErro]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); }, [toast]);

  const info = PAPEIS[papel];
  const visiveis = MODULOS.filter((m) => info.modulos.includes(m.id) && (m.id !== 'equipe' || online));
  const ativo: ModuloId = visiveis.some((m) => m.id === modulo) ? modulo : visiveis[0].id;
  const usuario = perfil?.nome ?? info.nome;

  const props: ModProps = {
    S, empresaId, atualizar, papel, usuario, online,
    pode: (m) => podeEditar(papel, m),
    avisar: (t, tipo = 'ok') => setToast({ t, tipo, id: Date.now() }),
    irPara: (m) => { setModulo(m); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  };

  const telas: Record<ModuloId, React.ReactElement> = {
    painel: <Painel {...props} />,
    recebimento: <Recebimento {...props} />,
    estufagem: <Estufagem {...props} />,
    volumes: <Volumes {...props} />,
    passagens: <Passagens {...props} />,
    combustivel: <Combustivel {...props} />,
    seca: <Seca {...props} />,
    dre: <DRE {...props} />,
    historico: <Historico {...props} />,
    rastreio: <Rastreio S={S} inicial={rastreioUrl ?? undefined} />,
    config: <Configuracoes {...props} substituir={substituir} />,
    equipe: <Equipe {...props} perfilId={perfil?.id ?? null} />,
  };

  const [txt, cls] = STATUS_TXT[status];

  return (
    <>
      <header>
        <div className="logo">
          <div className="logo-mark">🚢</div>
          <div>
            <h1>NavegaGestão AM</h1>
            <p>{S.config.empresa} · {S.config.embarcacao}</p>
          </div>
        </div>
        <div className="route-pill">{rotaTexto(S)}</div>
        <button className={cls} onClick={online ? sincronizarAgora : undefined} title={online ? 'Toque para sincronizar agora' : ''}>{txt}</button>
        <div className="header-actions">
          {online ? (
            <span className="usuario">{info.ico} {perfil?.nome} · {info.nome}</span>
          ) : (
            <select className="role-select" value={papelDemo} aria-label="Perfil de usuário (demonstração)" onChange={(e) => setPapelDemo(e.target.value as Papel)}>
              {(Object.keys(PAPEIS) as Papel[]).map((k) => <option key={k} value={k}>{PAPEIS[k].ico} Ver como {PAPEIS[k].nome}</option>)}
            </select>
          )}
          <button className={`btn btn-consultoria ${consultoria ? 'on' : ''}`} onClick={() => setConsultoria(!consultoria)}>
            {consultoria ? '✅ Modo Consultoria' : '💡 Modo Consultoria'}
          </button>
          <button className="btn btn-ghost" onClick={aoSair}>{online ? 'Sair' : bancoConfigurado ? 'Entrar com conta' : 'Sair'}</button>
        </div>
      </header>

      <div className="layout">
        <nav>
          {visiveis.map((m) => (
            <button key={m.id} className={ativo === m.id ? 'active' : ''} onClick={() => props.irPara(m.id)}>
              <span className="ico">{m.ico}</span><span className="lbl">{m.nome}</span>
            </button>
          ))}
          <div className="nav-foot">
            {info.ico} {info.nome}<br />
            {online ? 'Dados da empresa, sincronizados e guardados neste aparelho.' : 'Demonstração: dados só neste aparelho.'}
            <br /><br />NavegaGestão AM · v1.0
          </div>
        </nav>
        <main>
          {/* conflitos da sincronização offline: ficam visíveis até a equipe resolver */}
          {conflitos.length > 0 && (
            <div className="pilha-alertas" role="alert">
              {conflitos.map((c) => <div key={c.mensagem} className="alert alert-bad">{c.mensagem}</div>)}
            </div>
          )}
          {avisosSync.length > 0 && (
            <div className="pilha-alertas" role="alert">
              {avisosSync.map((a) => <div key={a} className="alert alert-warn">{a}</div>)}
              <button className="btn btn-linha" onClick={limparAvisosSync}>Entendi, fechar avisos</button>
            </div>
          )}
          {online && !carregado ? <div className="card">Carregando a viagem da empresa...</div> : telas[ativo]}
        </main>
      </div>
      {toast && <div key={toast.id} className={`toast alert alert-${toast.tipo}`} onClick={() => setToast(null)}>{toast.t}</div>}
    </>
  );
}
