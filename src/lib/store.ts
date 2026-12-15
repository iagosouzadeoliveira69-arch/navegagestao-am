import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  assinaturaConflito, avancarRelogio, carimbarAlteracoes, detectarConflitos, errosDoEstado,
  estadoValido, estadoVazio, jsonCanonico, mesclarComConflitos, novoCodigo, reverterNaoAutorizado, seed,
  type ConflitoSync, type Estado,
} from './domain';
import {
  aplicarFotoEnviada, AVISO_ARMAZENAMENTO, enviarFotosPendentes, fotosPendentes,
  removerFotosJaEnviadas, resumoArmazenamento, type ResumoArmazenamento,
} from './fotos';
import { supabase } from './supabase';

/* Estado da viagem:
   - sempre salvo no aparelho (abre e funciona sem sinal no rio);
   - no modo com login, enviado ao banco quando há sinal e recebido ao vivo
     das outras pessoas; as cópias são juntadas item a item (domain.mesclar),
     com relógio lógico por item/grupo — trabalho offline não é descartado:
     se o banco recusa uma alteração que o papel não pode fazer (configuração
     ou fechar viagem), só essa parte é revertida e o usuário é avisado;
   - conflitos da junção (lotação/zona estouradas) ficam visíveis até a
     equipe resolver, em vez de serem aceitos em silêncio;
   - fotos de canhoto sobem para o Supabase Storage quando há sinal e saem
     do JSON; sem o bucket (migração pendente) ou sem sinal, ficam no JSON
     como antes — nada se perde. */

export type StatusSync = 'local' | 'sincronizado' | 'enviando' | 'pendente' | 'sem-sinal' | 'erro';

/** Chave local de cada modo: a demonstração tem armazenamento próprio e
    isolado do da conta (a chave antiga da demo podia receber dados reais ao
    trocar de modo; por isso a chave nova, que começa limpa dos exemplos). */
export const chaveLocal = (empresaId: string | null) =>
  (empresaId ? `navegagestao-v3-${empresaId}` : 'navegagestao-demo-isolada-v1');

/** Identidade estável deste aparelho, usada no desempate do relógio lógico. */
function idAparelho(): string {
  try {
    const salvo = localStorage.getItem('navegagestao-aparelho');
    if (salvo) return salvo;
    const novo = novoCodigo('AP', 8);
    localStorage.setItem('navegagestao-aparelho', novo);
    return novo;
  } catch {
    return novoCodigo('AP', 8);
  }
}

function lerLocal(empresaId: string | null): Estado | null {
  try {
    const raw = localStorage.getItem(chaveLocal(empresaId));
    if (raw) return estadoValido(JSON.parse(raw)); // inválido: null (demo cai no seed; conta real, no vazio)
  } catch { /* dados corrompidos: começa do zero */ }
  return null;
}

function gravarLocal(empresaId: string | null, s: Estado): { erro: string | null; tamanho: number } {
  const json = JSON.stringify(s);
  try {
    localStorage.setItem(chaveLocal(empresaId), json);
    return { erro: null, tamanho: json.length };
  } catch {
    return {
      erro: 'A memória do navegador encheu e a última alteração pode não ter sido salva neste aparelho. '
        + 'Conecte-se para sincronizar (as fotos de canhoto saem do aparelho), faça um backup em Configurações '
        + 'e feche a viagem para liberar espaço.',
      tamanho: json.length,
    };
  }
}

const mb = (caracteres: number) => (caracteres / 1_000_000).toFixed(1).replace('.', ',');

export function useEstado(empresaId: string | null, nomeEmpresa?: string | null) {
  const online = empresaId !== null && supabase !== null;
  const [S, setS] = useState<Estado>(() => lerLocal(empresaId) ?? (empresaId ? estadoVazio() : seed()));
  const [status, setStatus] = useState<StatusSync>(online ? 'pendente' : 'local');
  const [erro, setErro] = useState<string | null>(null);
  const [avisosSync, setAvisosSync] = useState<string[]>([]);
  const [armazenamento, setArmazenamento] = useState<ResumoArmazenamento | null>(null);
  const [carregado, setCarregado] = useState(!online);
  const ultimoRemoto = useRef<string>(''); // JSON canônico da última versão igual à do banco
  const falhaEnvio = useRef<{ json: string; ate: number } | null>(null); // espera após erro, sem retry em loop
  const remotoInvalido = useRef(false); // banco com formato inválido: não sobrescrever sem restauração explícita
  const enviando = useRef(false);
  const enviandoFotos = useRef(false);
  const proximaTentativaFotos = useRef(0);
  const avisouFotos = useRef(false);
  const avisouQuota = useRef(false);
  const conflitosVistos = useRef<Set<string> | null>(null);
  const [aparelho] = useState(idAparelho);
  const SRef = useRef(S);
  SRef.current = S;
  // de qual empresa/modo é o estado em memória: sem isso, ao trocar de modo o
  // efeito de salvar gravava o estado antigo (ex.: dados reais) na chave do
  // modo novo (demonstração), misturando os dois.
  const donoDoEstado = useRef<string | null>(empresaId);

  const avisarSync = useCallback((mensagens: string[]) => {
    if (!mensagens.length) return;
    setAvisosSync((antes) => [...antes, ...mensagens.filter((m) => !antes.includes(m))]);
  }, []);

  // conflitos atuais (lotação/zona estouradas): visíveis até resolver
  const conflitos: ConflitoSync[] = useMemo(() => detectarConflitos(S), [S]);
  useEffect(() => {
    const assinaturas = new Set(conflitos.map(assinaturaConflito));
    if (conflitosVistos.current === null) {
      // primeira leitura (cópia local): registra sem alarmar; conflito que
      // nascer de uma junção posterior avisa na hora
      conflitosVistos.current = assinaturas;
      return;
    }
    const novos = conflitos.filter((c) => !conflitosVistos.current!.has(assinaturaConflito(c)));
    conflitosVistos.current = assinaturas;
    if (novos.length) avisarSync(novos.map((c) => c.mensagem));
  }, [conflitos, avisarSync]);

  // troca de empresa (login/logout/demo): recarrega a cópia local certa
  useEffect(() => {
    donoDoEstado.current = empresaId;
    setS(lerLocal(empresaId) ?? (empresaId ? estadoVazio() : seed()));
    setCarregado(!online);
    setStatus(online ? 'pendente' : 'local');
    setAvisosSync([]);
    conflitosVistos.current = null;
    avisouQuota.current = false;
    ultimoRemoto.current = '';
  }, [empresaId, online]);

  // salva no aparelho a cada mudança (só na chave do dono atual do estado)
  useEffect(() => {
    if (donoDoEstado.current !== empresaId) return;
    let atual = S;
    let r = gravarLocal(empresaId, atual);
    if (r.erro) {
      // emergência de quota: fotos já no Storage não precisam ficar no JSON
      const enxuto = removerFotosJaEnviadas(atual);
      if (enxuto !== atual) {
        atual = enxuto;
        r = gravarLocal(empresaId, atual);
        if (!r.erro) setS(atual);
      }
    }
    if (r.erro) setErro(r.erro);
    setArmazenamento((antes) => {
      const novo = resumoArmazenamento(atual);
      return antes && Math.abs(antes.tamanhoJson - novo.tamanhoJson) < 50_000
        && antes.qtdPendentesEnvio === novo.qtdPendentesEnvio ? antes : novo;
    });
    if (r.tamanho > AVISO_ARMAZENAMENTO && !avisouQuota.current) {
      avisouQuota.current = true;
      const resumo = resumoArmazenamento(atual);
      avisarSync([
        `⚠️ A memória deste aparelho está enchendo: a viagem já ocupa ~${mb(r.tamanho)} MB`
        + (resumo.qtdPendentesEnvio && online
          ? `, com ${resumo.qtdPendentesEnvio} foto(s) de canhoto ainda dentro dos dados. Conecte-se para elas subirem ao servidor e liberarem espaço.`
          : '. Faça um backup em Configurações e feche a viagem ao terminar para liberar espaço.'),
      ]);
    }
  }, [S, empresaId, avisarSync, online]);

  const puxar = useCallback(async (modo: 'mesclar' | 'reverter-nao-autorizado' = 'mesclar') => {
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
        ultimoRemoto.current = jsonCanonico(remoto);
        if (modo === 'reverter-nao-autorizado') {
          // avisa com base na cópia atual; a reversão em si usa o estado
          // mais recente dentro do setS (sem perder bipagem simultânea).
          // A config volta exatamente como está gravada no banco (sem a
          // migração preencher padrões), para o reenvio não ser recusado
          // de novo pelo trigger que compara o JSON da configuração.
          const configBruta = (data.dados as Estado).config ?? remoto.config;
          avisarSync(reverterNaoAutorizado(SRef.current, remoto, configBruta).avisos);
          setS((local) => {
            if (local.atualizadoEm === 0) return remoto;
            const revertido = reverterNaoAutorizado(local, remoto, configBruta).estado;
            // sem mudança de conteúdo, mantém o objeto atual: trocar por um
            // objeto novo a cada eco disparava salvar/enviar sem necessidade
            return jsonCanonico(revertido) === jsonCanonico(local) ? local : revertido;
          });
        } else {
          // conflitos de viagem fechada/divergente não aparecem no estado
          // final: recolhe as mensagens da junção e avisa (deduplicado)
          const mensagens: string[] = [];
          setS((local) => {
            if (local.atualizadoEm === 0) return remoto;
            const r = mesclarComConflitos(local, remoto);
            for (const c of r.conflitos) {
              if (c.tipo === 'viagem-fechada' || c.tipo === 'viagens-divergentes') mensagens.push(c.mensagem);
            }
            return jsonCanonico(r.estado) === jsonCanonico(local) ? local : r.estado;
          });
          queueMicrotask(() => avisarSync(mensagens));
        }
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
  }, [online, empresaId, nomeEmpresa, avisarSync]);

  const enviar = useCallback(async (forcar = false) => {
    if (!online || !supabase || !empresaId || enviando.current) return;
    if (remotoInvalido.current) { setStatus('erro'); return; }
    const atual = SRef.current;
    const erros = errosDoEstado(atual);
    if (erros.length) { setErro(`Estado local inválido, não enviado: ${erros[0]}`); setStatus('erro'); return; }
    // comparação canônica: o jsonb do banco reordena as chaves, e comparar
    // o JSON puro fazia o app reenviar o mesmo conteúdo para sempre
    const json = jsonCanonico(atual);
    if (json === ultimoRemoto.current) { falhaEnvio.current = null; setStatus('sincronizado'); return; }
    if (!navigator.onLine) { setStatus('sem-sinal'); return; }
    // o mesmo conteúdo já falhou há pouco: espera em vez de alternar
    // Enviando/Erro a cada tentativa automática (edição nova libera na hora,
    // porque o conteúdo muda; sincronizarAgora força)
    if (!forcar && falhaEnvio.current?.json === json && Date.now() < falhaEnvio.current.ate) {
      setStatus('erro');
      return;
    }
    enviando.current = true;
    setStatus('enviando');
    try {
      const { error } = await supabase.from('viagem_estado').upsert({ empresa_id: empresaId, dados: atual });
      if (error) throw error;
      ultimoRemoto.current = json;
      falhaEnvio.current = null;
      setErro(null);
      setStatus(jsonCanonico(SRef.current) === json ? 'sincronizado' : 'pendente');
    } catch (e) {
      falhaEnvio.current = { json, ate: Date.now() + 60_000 };
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      if (/configura|fechar a viagem|papel|permiss/i.test(msg)) {
        // o banco recusou uma alteração que este papel não pode fazer:
        // reverte só essa parte e mantém o trabalho offline (antes, a cópia
        // local inteira era substituída pela do banco e o trabalho sumia).
        // O estado resultante difere do banco, então o efeito de envio
        // reenvia o restante automaticamente.
        setErro(msg);
        await puxar('reverter-nao-autorizado');
      } else {
        setErro(/fetch|network/i.test(msg) ? null : msg);
        setStatus(navigator.onLine ? 'erro' : 'sem-sinal');
      }
    } finally {
      enviando.current = false;
    }
  }, [online, empresaId, puxar]);

  /** Sobe fotos de canhoto pendentes e tira os data URLs do JSON.
      Sem bucket (migração pendente) ou sem sinal, as fotos ficam no JSON
      como antes e a tentativa se repete com espera — nada se perde. */
  const enviarFotos = useCallback(async (forcar = false) => {
    if (!online || !supabase || !empresaId || enviandoFotos.current) return;
    // foto que já tem arquivo no Storage não precisa continuar no JSON
    const enxuto = removerFotosJaEnviadas(SRef.current);
    if (enxuto !== SRef.current) {
      setS((s) => carimbarAlteracoes(s, removerFotosJaEnviadas(s), aparelho));
    }
    if (!navigator.onLine) return;
    if (!forcar && Date.now() < proximaTentativaFotos.current) return;
    if (!fotosPendentes(SRef.current).length) return;
    enviandoFotos.current = true;
    try {
      const r = await enviarFotosPendentes(supabase, empresaId, SRef.current);
      if (r.enviadas.length) {
        setS((s) => carimbarAlteracoes(
          s,
          r.enviadas.reduce((acc, e) => aplicarFotoEnviada(acc, e.cargaId, e.fotoRef), s),
          aparelho,
        ));
      }
      if (r.falhas) {
        proximaTentativaFotos.current = Date.now() + 5 * 60_000;
        if (!avisouFotos.current) {
          avisouFotos.current = true;
          avisarSync([
            '📷 As fotos de canhoto ainda estão guardadas dentro dos dados da viagem (o armazenamento de fotos '
            + 'do servidor não respondeu — pode ser a migração pendente). Nada se perdeu; o envio é tentado de novo automaticamente.',
          ]);
        }
      }
    } finally {
      enviandoFotos.current = false;
    }
  }, [online, empresaId, avisarSync, aparelho]);

  // primeira carga + tempo real + volta do sinal
  useEffect(() => {
    if (!online || !supabase || !empresaId) return;
    puxar();
    const canal = supabase
      .channel(`viagem-${empresaId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viagem_estado', filter: `empresa_id=eq.${empresaId}` }, () => { puxar(); })
      .subscribe();
    const aoVoltar = () => { puxar().then(() => enviar(true)).then(() => enviarFotos(true)); };
    const aoSair = () => setStatus('sem-sinal');
    const aoFocar = () => { if (document.visibilityState === 'visible') puxar(); };
    window.addEventListener('online', aoVoltar);
    window.addEventListener('offline', aoSair);
    document.addEventListener('visibilitychange', aoFocar);
    const t = setInterval(() => { if (document.visibilityState === 'visible') { enviar(); enviarFotos(); } }, 20000);
    return () => {
      supabase!.removeChannel(canal);
      window.removeEventListener('online', aoVoltar);
      window.removeEventListener('offline', aoSair);
      document.removeEventListener('visibilitychange', aoFocar);
      clearInterval(t);
    };
  }, [online, empresaId, puxar, enviar, enviarFotos]);

  // envia 1 s depois da última mudança; fotos sobem logo depois
  useEffect(() => {
    if (!online || !carregado) return;
    if (jsonCanonico(S) === ultimoRemoto.current) {
      setStatus('sincronizado');
      const tf = setTimeout(() => enviarFotos(), 1500);
      return () => clearTimeout(tf);
    }
    // mesmo conteúdo que já falhou: mantém o erro estável até a próxima
    // tentativa agendada, sem alternar Salvando/Enviando/Erro
    const falha = falhaEnvio.current;
    if (falha && falha.json === jsonCanonico(S) && Date.now() < falha.ate) {
      setStatus(navigator.onLine ? 'erro' : 'sem-sinal');
      const t = setTimeout(enviar, falha.ate - Date.now());
      return () => clearTimeout(t);
    }
    setStatus(navigator.onLine ? 'pendente' : 'sem-sinal');
    const t = setTimeout(enviar, 1000);
    return () => clearTimeout(t);
  }, [S, online, carregado, enviar, enviarFotos]);

  /** Aplica uma alteração carimbando o que mudou (relógio lógico por item
      e por grupo escalar — base da junção entre aparelhos). */
  const atualizar = useCallback((fn: (s: Estado) => Estado) => {
    setS((s) => carimbarAlteracoes(s, fn(s), aparelho));
  }, [aparelho]);

  const substituir = useCallback((novo: Estado) => {
    remotoInvalido.current = false; // restauração explícita do dono/demo
    // restauração de backup / recomeço: configuração e escalares ganham
    // carimbo novo para valerem na junção; os itens mantêm os carimbos do
    // backup (item mais novo no banco continua vencendo — ver PR)
    setS((s) => {
      const c = avancarRelogio(s.relogio, aparelho);
      return {
        ...novo,
        config: { ...novo.config, atualizadoEm: Math.max(novo.config.atualizadoEm || 0, c.t), relogio: c },
        carimbos: { combustivel: c, etapa: c, cenario: c, regua: c, viagem: c },
        relogio: c,
        atualizadoEm: Math.max(novo.atualizadoEm || 0, c.t),
      };
    });
  }, [aparelho]);

  return {
    S, atualizar, substituir, status, erro, limparErro: () => setErro(null), carregado,
    conflitos, avisosSync, limparAvisosSync: () => setAvisosSync([]), armazenamento,
    sincronizarAgora: () => puxar().then(() => enviar(true)).then(() => enviarFotos(true)),
  };
}
