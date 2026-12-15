import { useCallback, useEffect, useRef, useState } from 'react';
import { errosDoEstado, estadoVazio, estadoValido, mesclar, seed, type Estado } from './domain';
import { supabase } from './supabase';

/* Estado da viagem:
   - sempre salvo no aparelho (abre e funciona sem sinal no rio);
   - no modo com login, enviado ao banco quando há sinal e recebido ao vivo
     das outras pessoas; as cópias são juntadas item a item (domain.mesclar). */

export type StatusSync = 'local' | 'sincronizado' | 'enviando' | 'pendente' | 'sem-sinal' | 'erro';

/** Chave local de cada modo: a demonstração tem armazenamento próprio e
    isolado do da conta (a chave antiga da demo podia receber dados reais ao
    trocar de modo; por isso a chave nova, que começa limpa dos exemplos). */
export const chaveLocal = (empresaId: string | null) =>
  (empresaId ? `navegagestao-v3-${empresaId}` : 'navegagestao-demo-isolada-v1');

function lerLocal(empresaId: string | null): Estado | null {
  try {
    const raw = localStorage.getItem(chaveLocal(empresaId));
    if (raw) return estadoValido(JSON.parse(raw)); // inválido: null (demo cai no seed; conta real, no vazio)
  } catch { /* dados corrompidos: começa do zero */ }
  return null;
}

function gravarLocal(empresaId: string | null, s: Estado): string | null {
  try {
    localStorage.setItem(chaveLocal(empresaId), JSON.stringify(s));
    return null;
  } catch {
    return 'A memória do navegador encheu. Faça um backup (Configurações) e feche a viagem para liberar espaço.';
  }
}

export function useEstado(empresaId: string | null, nomeEmpresa?: string | null) {
  const online = empresaId !== null && supabase !== null;
  const [S, setS] = useState<Estado>(() => lerLocal(empresaId) ?? (empresaId ? estadoVazio() : seed()));
  const [status, setStatus] = useState<StatusSync>(online ? 'pendente' : 'local');
  const [erro, setErro] = useState<string | null>(null);
  const [carregado, setCarregado] = useState(!online);
  const ultimoRemoto = useRef<string>(''); // JSON da última versão igual à do banco
  const remotoInvalido = useRef(false); // banco com formato inválido: não sobrescrever sem restauração explícita
  const enviando = useRef(false);
  const SRef = useRef(S);
  SRef.current = S;
  // de qual empresa/modo é o estado em memória: sem isso, ao trocar de modo o
  // efeito de salvar gravava o estado antigo (ex.: dados reais) na chave do
  // modo novo (demonstração), misturando os dois.
  const donoDoEstado = useRef<string | null>(empresaId);

  // troca de empresa (login/logout/demo): recarrega a cópia local certa
  useEffect(() => {
    donoDoEstado.current = empresaId;
    setS(lerLocal(empresaId) ?? (empresaId ? estadoVazio() : seed()));
    setCarregado(!online);
    setStatus(online ? 'pendente' : 'local');
    ultimoRemoto.current = '';
  }, [empresaId, online]);

  // salva no aparelho a cada mudança (só na chave do dono atual do estado)
  useEffect(() => {
    if (donoDoEstado.current !== empresaId) return;
    const e = gravarLocal(empresaId, S);
    if (e) setErro(e);
  }, [S, empresaId]);

  const puxar = useCallback(async (substituir = false) => {
    if (!online || !supabase || !empresaId) return;
    if (!navigator.onLine) { setStatus('sem-sinal'); setCarregado(true); return; }
    try {
      const { data, error } = await supabase.from('viagem_estado').select('dados').eq('empresa_id', empresaId).maybeSingle();
      if (error) throw error;
      if (data?.dados) {
        const remoto = estadoValido(data.dados);
        if (!remoto) {
          // Não substitui a cópia local nem vira demonstração; e bloqueia o
          // envio automático para não apagar o que está no banco sem o dono
          // restaurar um backup válido (substituir libera o bloqueio).
          remotoInvalido.current = true;
          setErro('Os dados da viagem no banco estão em formato inválido e não foram substituídos. Restaure um backup válido em Configurações ou fale com o dono.');
          setStatus('erro');
          setCarregado(true);
          return;
        }
        remotoInvalido.current = false;
        ultimoRemoto.current = JSON.stringify(remoto);
        setS((local) => {
          if (substituir || local.atualizadoEm === 0) return remoto;
          return mesclar(local, remoto);
        });
      } else {
        // empresa nova: começa a viagem com o nome da empresa
        setS((local) => (local.atualizadoEm === 0 && nomeEmpresa
          ? { ...local, config: { ...local.config, empresa: nomeEmpresa, atualizadoEm: Date.now() }, atualizadoEm: Date.now() }
          : local));
      }
      setCarregado(true);
    } catch (e) {
      setCarregado(true);
      setStatus(navigator.onLine ? 'erro' : 'sem-sinal');
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, [online, empresaId, nomeEmpresa]);

  const enviar = useCallback(async () => {
    if (!online || !supabase || !empresaId || enviando.current) return;
    if (remotoInvalido.current) { setStatus('erro'); return; }
    const atual = SRef.current;
    const erros = errosDoEstado(atual);
    if (erros.length) { setErro(`Estado local inválido, não enviado: ${erros[0]}`); setStatus('erro'); return; }
    const json = JSON.stringify(atual);
    if (json === ultimoRemoto.current) { setStatus('sincronizado'); return; }
    if (!navigator.onLine) { setStatus('sem-sinal'); return; }
    enviando.current = true;
    setStatus('enviando');
    try {
      const { error } = await supabase.from('viagem_estado').upsert({ empresa_id: empresaId, dados: atual });
      if (error) throw error;
      ultimoRemoto.current = json;
      setErro(null);
      setStatus(JSON.stringify(SRef.current) === json ? 'sincronizado' : 'pendente');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      if (/configura|fechar a viagem|papel|permiss/i.test(msg)) {
        // o banco recusou uma alteração que este papel não pode fazer: volta para a versão do banco
        setErro(msg);
        await puxar(true);
      } else {
        setErro(/fetch|network/i.test(msg) ? null : msg);
        setStatus(navigator.onLine ? 'erro' : 'sem-sinal');
      }
    } finally {
      enviando.current = false;
    }
  }, [online, empresaId, puxar]);

  // primeira carga + tempo real + volta do sinal
  useEffect(() => {
    if (!online || !supabase || !empresaId) return;
    puxar();
    const canal = supabase
      .channel(`viagem-${empresaId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viagem_estado', filter: `empresa_id=eq.${empresaId}` }, () => { puxar(); })
      .subscribe();
    const aoVoltar = () => { puxar().then(enviar); };
    const aoSair = () => setStatus('sem-sinal');
    const aoFocar = () => { if (document.visibilityState === 'visible') puxar(); };
    window.addEventListener('online', aoVoltar);
    window.addEventListener('offline', aoSair);
    document.addEventListener('visibilitychange', aoFocar);
    const t = setInterval(() => { if (document.visibilityState === 'visible') enviar(); }, 20000);
    return () => {
      supabase!.removeChannel(canal);
      window.removeEventListener('online', aoVoltar);
      window.removeEventListener('offline', aoSair);
      document.removeEventListener('visibilitychange', aoFocar);
      clearInterval(t);
    };
  }, [online, empresaId, puxar, enviar]);

  // envia 1 s depois da última mudança
  useEffect(() => {
    if (!online || !carregado) return;
    if (JSON.stringify(S) === ultimoRemoto.current) { setStatus('sincronizado'); return; }
    setStatus(navigator.onLine ? 'pendente' : 'sem-sinal');
    const t = setTimeout(enviar, 1000);
    return () => clearTimeout(t);
  }, [S, online, carregado, enviar]);

  /** Aplica uma alteração e carimba a hora (base da junção entre aparelhos). */
  const atualizar = useCallback((fn: (s: Estado) => Estado) => {
    setS((s) => ({ ...fn(s), atualizadoEm: Math.max(Date.now(), s.atualizadoEm + 1) }));
  }, []);

  const substituir = useCallback((novo: Estado) => {
    remotoInvalido.current = false; // restauração explícita do dono/demo
    setS({ ...novo, atualizadoEm: Date.now() });
  }, []);

  return { S, atualizar, substituir, status, erro, limparErro: () => setErro(null), carregado, sincronizarAgora: () => puxar().then(enviar) };
}
