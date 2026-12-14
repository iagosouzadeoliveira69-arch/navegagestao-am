import { useState } from 'react';
import { supabase, traduzErro } from '../lib/supabase';

/* Entrada no sistema:
   1) e-mail e senha (criar conta ou entrar);
   2) primeiro acesso: criar a empresa (vira Dono) ou usar o código de convite. */

export function Login({ aoDemo, conviteUrl }: { aoDemo: () => void; conviteUrl: string | null }) {
  const [modo, setModo] = useState<'entrar' | 'criar' | 'esqueci'>(conviteUrl ? 'criar' : 'entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar() {
    if (!supabase) return;
    setOcupado(true);
    setMsg(null);
    try {
      const volta = `${location.origin}${location.pathname}${conviteUrl ? `?convite=${conviteUrl}` : ''}`;
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
        if (error) throw error;
      } else if (modo === 'criar') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: senha, options: { emailRedirectTo: volta } });
        if (error) throw error;
        if (!data.session) setMsg({ t: 'Conta criada! Abra o e-mail de confirmação (veja também o spam), toque no link e depois entre aqui com e-mail e senha.', ok: true });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: volta });
        if (error) throw error;
        setMsg({ t: 'Se o e-mail tiver conta, chega um link para criar uma nova senha.', ok: true });
      }
    } catch (e) {
      setMsg({ t: traduzErro(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="acesso">
      <div className="acesso-card">
        <div className="logo" style={{ justifyContent: 'center', marginBottom: 6 }}>
          <div className="logo-mark">🚢</div>
          <div><h1>NavegaGestão AM</h1><p>Torre de Controle &amp; Eficiência Fluvial</p></div>
        </div>
        {conviteUrl && <div className="alert alert-ok" style={{ margin: '12px 0' }}>Você recebeu o convite <b>{conviteUrl}</b>. Crie sua conta (ou entre) para usar.</div>}
        <div className="seg" style={{ margin: '14px 0' }}>
          <button className={modo === 'entrar' ? 'on' : ''} onClick={() => setModo('entrar')}>Entrar</button>
          <button className={modo === 'criar' ? 'on' : ''} onClick={() => setModo('criar')}>Criar conta</button>
        </div>
        <form className="form-grid" style={{ gridTemplateColumns: '1fr' }} onSubmit={(e) => { e.preventDefault(); enviar(); }}>
          <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {modo !== 'esqueci' && <label>Senha<input type="password" autoComplete={modo === 'criar' ? 'new-password' : 'current-password'} minLength={6} required value={senha} onChange={(e) => setSenha(e.target.value)} /></label>}
          <button className="btn btn-primario" disabled={ocupado} type="submit">{ocupado ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : modo === 'criar' ? 'Criar conta' : 'Enviar link'}</button>
        </form>
        {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-bad'}`} style={{ marginTop: 12 }}>{msg.t}</div>}
        {modo === 'entrar' && <button className="link" onClick={() => setModo('esqueci')}>Esqueci a senha</button>}
        <hr />
        <button className="btn btn-linha" style={{ width: '100%' }} onClick={aoDemo}>Ver demonstração sem login</button>
        <p className="hint" style={{ textAlign: 'center' }}>Na demonstração, os dados ficam só neste aparelho e dá para trocar de perfil para ver cada função.</p>
      </div>
    </div>
  );
}

export function PrimeiroAcesso({ email, conviteUrl, aoConcluir, aoSair }: { email: string; conviteUrl: string | null; aoConcluir: () => void; aoSair: () => void }) {
  const [modo, setModo] = useState<'convite' | 'empresa'>(conviteUrl ? 'convite' : 'empresa');
  const [nome, setNome] = useState('');
  const [empresa, setEmpresa] = useState('');
  const [codigo, setCodigo] = useState(conviteUrl ?? '');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function confirmar() {
    if (!supabase) return;
    if (!nome.trim()) { setMsg('Informe seu nome.'); return; }
    setOcupado(true);
    setMsg('');
    try {
      if (modo === 'empresa') {
        const { error } = await supabase.rpc('criar_empresa', { p_empresa: empresa, p_nome: nome });
        if (error) throw error;
      } else {
        const { error } = await supabase.rpc('aceitar_convite', { p_codigo: codigo, p_nome: nome });
        if (error) throw error;
      }
      history.replaceState(null, '', location.pathname);
      aoConcluir();
    } catch (e) {
      setMsg(traduzErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="acesso">
      <div className="acesso-card">
        <h2 style={{ marginBottom: 4 }}>Bem-vindo!</h2>
        <p className="hint" style={{ marginTop: 0 }}>Conectado como {email}. Falta só um passo.</p>
        <div className="seg" style={{ margin: '14px 0' }}>
          <button className={modo === 'convite' ? 'on' : ''} onClick={() => setModo('convite')}>Tenho um convite</button>
          <button className={modo === 'empresa' ? 'on' : ''} onClick={() => setModo('empresa')}>Sou o dono</button>
        </div>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <label>Seu nome<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Como a equipe te chama" /></label>
          {modo === 'empresa'
            ? <label>Nome da empresa de navegação<input value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="Ex.: Navegação Samaúma" /></label>
            : <label>Código do convite<input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} placeholder="6 letras/números" /></label>}
          <button className="btn btn-primario" disabled={ocupado} onClick={confirmar}>{ocupado ? 'Aguarde...' : modo === 'empresa' ? 'Criar empresa' : 'Entrar na equipe'}</button>
        </div>
        {msg && <div className="alert alert-bad" style={{ marginTop: 12 }}>{msg}</div>}
        <p className="hint">{modo === 'empresa' ? 'Você será o Dono e poderá convidar comandante, conferente e bilheteiro.' : 'O código vem do dono da embarcação, pelo WhatsApp.'}</p>
        <button className="link" onClick={aoSair}>Sair</button>
      </div>
    </div>
  );
}
