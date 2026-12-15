import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Papel } from './domain';

/* Cliente Supabase. As chaves vêm de .env.production (públicas por desenho:
   a segurança fica nas regras RLS do banco — ver supabase/schema.sql).
   Sem as variáveis, o app roda só em modo demonstração, no aparelho. */

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && anon
  ? createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;
export const bancoConfigurado = supabase !== null;

export interface Perfil {
  id: string;
  empresa_id: string;
  nome: string;
  email: string | null;
  papel: Papel;
  ativo: boolean;
}

export async function carregarPerfil(): Promise<{ perfil: Perfil | null; empresa: string | null }> {
  if (!supabase) return { perfil: null, empresa: null };
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { perfil: null, empresa: null };
  const { data, error } = await supabase.from('perfis').select('id,empresa_id,nome,email,papel,ativo').eq('id', u.user.id).maybeSingle();
  if (error) throw error;
  if (!data) return { perfil: null, empresa: null };
  const { data: emp } = await supabase.from('empresas').select('nome').eq('id', data.empresa_id).maybeSingle();
  return { perfil: data as Perfil, empresa: emp?.nome ?? null };
}

export function traduzErro(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(msg)) return 'Confirme o e-mail (veja a caixa de entrada e o spam) e entre de novo.';
  if (/User already registered/i.test(msg)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/Password should be at least/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/rate limit/i.test(msg)) return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sem conexão com a internet agora.';
  return msg;
}
