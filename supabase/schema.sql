-- NavegaGestão AM — esquema do banco (Supabase / PostgreSQL)
-- Já aplicado no projeto Supabase "NavegaGestão AM". Para recriar em outro
-- projeto: Supabase Dashboard > SQL Editor > cole tudo > Run.
--
-- Modelo:
--   empresas         uma por transportadora
--   perfis           cada pessoa logada, com o papel (dono, comandante...)
--   convites         código que o dono gera para cada função entrar
--   viagem_estado    a viagem em andamento da empresa (documento JSON que o app
--                    sincroniza; funciona offline e junta as alterações por item)
-- Segurança (RLS): cada empresa só enxerga os próprios dados. Só o dono muda
-- configurações, fecha viagem e administra a equipe.

create extension if not exists pgcrypto;

do $$ begin
  create type papel_usuario as enum ('dono','comandante','conferente','bilheteiro');
exception when duplicate_object then null; end $$;

create table if not exists empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  criado_em timestamptz not null default now()
);

create table if not exists perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  email text,
  papel papel_usuario not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create index if not exists perfis_empresa_idx on perfis(empresa_id);

create table if not exists convites (
  codigo text primary key,
  empresa_id uuid not null references empresas(id) on delete cascade,
  papel papel_usuario not null,
  criado_por uuid references perfis(id) on delete set null,
  usado_por uuid references perfis(id) on delete set null,
  usado_em timestamptz,
  criado_em timestamptz not null default now(),
  expira_em timestamptz,   -- convite vale 7 dias
  revogado_em timestamptz  -- dono pode revogar antes do uso
);
create index if not exists convites_empresa_idx on convites(empresa_id);

create table if not exists viagem_estado (
  empresa_id uuid primary key references empresas(id) on delete cascade,
  dados jsonb not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references perfis(id) on delete set null
);

-- ---------- Funções de apoio (rodam com privilégio, sem expor tabelas) ----------
create or replace function minha_empresa() returns uuid
language sql stable security definer set search_path = public as $$
  select empresa_id from perfis where id = auth.uid() and ativo
$$;

create or replace function meu_papel() returns papel_usuario
language sql stable security definer set search_path = public as $$
  select papel from perfis where id = auth.uid() and ativo
$$;

-- Dono cria a empresa no primeiro acesso
create or replace function criar_empresa(p_empresa text, p_nome text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro.'; end if;
  if exists (select 1 from perfis where id = auth.uid()) then
    raise exception 'Este usuário já pertence a uma empresa.';
  end if;
  insert into empresas(nome) values (coalesce(nullif(trim(p_empresa), ''), 'Minha Navegação')) returning id into v_id;
  insert into perfis(id, empresa_id, nome, email, papel)
    values (auth.uid(), v_id, coalesce(nullif(trim(p_nome), ''), 'Dono'), auth.email(), 'dono');
  return v_id;
end $$;

-- Dono gera um código de convite para uma função
create or replace function criar_convite(p_papel papel_usuario)
returns text language plpgsql security definer set search_path = public as $$
declare v_cod text;
begin
  if meu_papel() is distinct from 'dono' then raise exception 'Só o dono pode convidar.'; end if;
  if p_papel = 'dono' then raise exception 'Convite não cria outro dono.'; end if;
  loop
    v_cod := upper(substr(translate(encode(extensions.gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 6));
    exit when length(v_cod) = 6 and not exists (select 1 from convites where codigo = v_cod);
  end loop;
  insert into convites(codigo, empresa_id, papel, criado_por, expira_em)
    values (v_cod, minha_empresa(), p_papel, auth.uid(), now() + interval '7 days');
  return v_cod;
end $$;

-- Funcionário entra na empresa com o código
create or replace function aceitar_convite(p_codigo text, p_nome text)
returns papel_usuario language plpgsql security definer set search_path = public as $$
declare v convites;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro.'; end if;
  if exists (select 1 from perfis where id = auth.uid()) then
    raise exception 'Este usuário já pertence a uma empresa.';
  end if;
  select * into v from convites where codigo = upper(trim(p_codigo)) for update;
  if not found then raise exception 'Código de convite não encontrado.'; end if;
  if v.usado_por is not null then raise exception 'Este convite já foi usado. Peça um novo ao dono.'; end if;
  if v.revogado_em is not null then raise exception 'Este convite foi revogado. Peça um novo ao dono.'; end if;
  if v.expira_em is not null and v.expira_em < now() then
    raise exception 'Este convite expirou. Peça um novo ao dono.';
  end if;
  if v.papel = 'dono' then raise exception 'Convite não cria outro dono. Peça um novo ao dono.'; end if;
  insert into perfis(id, empresa_id, nome, email, papel)
    values (auth.uid(), v.empresa_id, coalesce(nullif(trim(p_nome), ''), 'Colaborador'), auth.email(), v.papel);
  update convites set usado_por = auth.uid(), usado_em = now() where codigo = v.codigo;
  return v.papel;
end $$;

-- Dono muda a função ou desativa alguém da equipe
create or replace function alterar_membro(p_id uuid, p_papel papel_usuario, p_ativo boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_atual papel_usuario;
begin
  if meu_papel() is distinct from 'dono' then raise exception 'Só o dono administra a equipe.'; end if;
  select papel into v_atual from perfis where id = p_id and empresa_id = minha_empresa();
  if not found then raise exception 'Pessoa não encontrada na sua empresa.'; end if;
  if p_papel = 'dono' and v_atual <> 'dono' then
    raise exception 'Não é possível promover a dono por aqui.';
  end if;
  if p_id = auth.uid() and (p_papel <> 'dono' or not p_ativo) then
    raise exception 'Você não pode tirar o próprio acesso de dono.';
  end if;
  update perfis set papel = p_papel, ativo = p_ativo where id = p_id;
end $$;

-- Dono revoga um convite ainda não usado
create or replace function revogar_convite(p_codigo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if meu_papel() is distinct from 'dono' then raise exception 'Só o dono pode revogar convites.'; end if;
  update convites set revogado_em = now()
   where codigo = upper(trim(p_codigo))
     and empresa_id = minha_empresa()
     and usado_por is null
     and revogado_em is null;
  if not found then raise exception 'Convite não encontrado ou já usado/revogado.'; end if;
end $$;

-- Rastreio público da encomenda pelo código da etiqueta (sem login)
create or replace function rastrear(p_codigo text)
returns table(codigo text, mercadoria text, destino text, status text, empresa text, recebido_por text, entregue_em bigint, viagem text, saida text)
language sql stable security definer set search_path = public as $$
  select c->>'id', c->>'nome', c->>'destino', c->>'status', e.nome,
         split_part(coalesce(c->'canhoto'->>'recebidoPor', ''), ' ', 1),
         nullif(c->'canhoto'->>'quando', '')::bigint,
         v.dados->>'viagemNome', v.dados->>'saida'
  from viagem_estado v
  join empresas e on e.id = v.empresa_id
  cross join lateral jsonb_array_elements(v.dados->'cargas') c
  where upper(c->>'id') = upper(trim(p_codigo))
    and coalesce((c->>'removido')::boolean, false) = false
  limit 1
$$;

-- Proteções no estado da viagem: só o dono muda configuração e fecha viagem
create or replace function proteger_viagem_estado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.empresa_id is distinct from minha_empresa() then
    raise exception 'Sem acesso a esta empresa.';
  end if;
  if tg_op = 'UPDATE' and meu_papel() is distinct from 'dono' then
    if (new.dados->'config') is distinct from (old.dados->'config') then
      raise exception 'Só o dono pode alterar as configurações.';
    end if;
    if (new.dados->>'viagemId') is distinct from (old.dados->>'viagemId') then
      raise exception 'Só o dono pode fechar a viagem.';
    end if;
  end if;
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;

drop trigger if exists viagem_estado_protecao on viagem_estado;
create trigger viagem_estado_protecao before insert or update on viagem_estado
  for each row execute function proteger_viagem_estado();

-- ---------- RLS ----------
alter table empresas enable row level security;
alter table perfis enable row level security;
alter table convites enable row level security;
alter table viagem_estado enable row level security;

drop policy if exists empresas_leitura on empresas;
create policy empresas_leitura on empresas for select to authenticated
  using (id = minha_empresa());

drop policy if exists perfis_leitura on perfis;
create policy perfis_leitura on perfis for select to authenticated
  using (id = auth.uid() or empresa_id = minha_empresa());

drop policy if exists convites_leitura on convites;
create policy convites_leitura on convites for select to authenticated
  using (empresa_id = minha_empresa() and meu_papel() = 'dono');

drop policy if exists viagem_leitura on viagem_estado;
create policy viagem_leitura on viagem_estado for select to authenticated
  using (empresa_id = minha_empresa());

drop policy if exists viagem_insercao on viagem_estado;
create policy viagem_insercao on viagem_estado for insert to authenticated
  with check (empresa_id = minha_empresa());

drop policy if exists viagem_alteracao on viagem_estado;
create policy viagem_alteracao on viagem_estado for update to authenticated
  using (empresa_id = minha_empresa()) with check (empresa_id = minha_empresa());

-- ---------- Permissões das funções ----------
revoke all on function criar_empresa(text, text) from public, anon;
revoke all on function criar_convite(papel_usuario) from public, anon;
revoke all on function aceitar_convite(text, text) from public, anon;
revoke all on function alterar_membro(uuid, papel_usuario, boolean) from public, anon;
revoke all on function revogar_convite(text) from public, anon;
grant execute on function criar_empresa(text, text) to authenticated;
grant execute on function criar_convite(papel_usuario) to authenticated;
grant execute on function aceitar_convite(text, text) to authenticated;
grant execute on function alterar_membro(uuid, papel_usuario, boolean) to authenticated;
grant execute on function revogar_convite(text) to authenticated;
grant execute on function rastrear(text) to anon, authenticated;
revoke execute on function minha_empresa() from public, anon;
revoke execute on function meu_papel() from public, anon;
grant execute on function minha_empresa() to authenticated;
grant execute on function meu_papel() to authenticated;
revoke all on function proteger_viagem_estado() from public, anon, authenticated;

-- ---------- Tempo real (todos veem a mesma viagem ao vivo) ----------
do $$ begin
  alter publication supabase_realtime add table viagem_estado;
exception when duplicate_object then null; end $$;
