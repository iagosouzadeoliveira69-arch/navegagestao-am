import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/* Cliente Supabase opcional.
   - Sem as variáveis de ambiente, o app roda 100% local (localStorage),
     que é o modo de demonstração e o modo offline no rio.
   - Com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY definidas (no Lovable,
     em Settings > Environment, ou no arquivo .env local), o mesmo app passa
     a sincronizar com o banco: vários usuários, vários aparelhos.
   A chave anon é pública por desenho; a segurança fica nas políticas RLS
   do banco (ver supabase/schema.sql). Nunca coloque a service_role aqui. */

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null;
export const modoOnline = supabase !== null;
