-- NavegaGestão AM — esquema do banco (Supabase / PostgreSQL)
-- Como aplicar: Supabase Dashboard > SQL Editor > cole tudo > Run.
-- No Lovable: ative o banco do projeto (Lovable Cloud) e rode este SQL no editor dele.
-- Modelo pensado para começar com 4 usuários e crescer sem retrabalho:
-- cada empresa enxerga só os próprios dados (RLS por empresa_id).

create extension if not exists pgcrypto;

-- ---------- Empresas e pessoas ----------
create table if not exists empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cnpj text,
  criado_em timestamptz not null default now()
);

create type papel_usuario as enum ('dono','comandante','conferente','bilheteiro','tripulante','agente_local','cliente');

create table if not exists perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  papel papel_usuario not null default 'tripulante',
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------- Frota e rotas ----------
create table if not exists embarcacoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  tipo text not null default 'balsa',            -- balsa | barco_misto | recreio | lancha
  capacidade_m3 numeric not null default 180,
  calado_max_t numeric not null default 60,
  capacidade_passageiros int,
  criado_em timestamptz not null default now()
);

create table if not exists rotas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,                             -- ex.: Manaus -> Coari -> Tefé -> Tabatinga
  paradas jsonb not null default '[]',            -- ["Coari","Tefé","Tabatinga"] na ordem
  criado_em timestamptz not null default now()
);

-- ---------- Viagens e cargas ----------
create type cenario_rio as enum ('cheia','vazante','seca');
create type status_volume as enum ('porto','embarcado','entregue','ocorrencia');

create table if not exists viagens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  embarcacao_id uuid not null references embarcacoes(id),
  rota_id uuid references rotas(id),
  comandante_id uuid references perfis(id),
  etapa int not null default 0,                   -- 0 pré-embarque ... 4 fechamento
  cenario cenario_rio not null default 'cheia',
  saida_prevista timestamptz,
  chegada_prevista timestamptz,
  criado_em timestamptz not null default now()
);

create table if not exists cargas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  viagem_id uuid not null references viagens(id) on delete cascade,
  codigo text not null,                           -- etiqueta/QR, ex.: NG-1001
  nome text not null,
  destino text not null,
  peso_kg numeric not null,
  cubagem_m3 numeric not null,
  tipo text not null default 'caixa',             -- frágil | pesada | fardo | caixa
  zona text,                                      -- popa-bb, meio-be, proa-bb... (null = no porto)
  status status_volume not null default 'porto',
  frete_kg numeric,
  recebido_por uuid references perfis(id),
  entregue_em timestamptz,
  canhoto_foto_url text,
  criado_em timestamptz not null default now(),
  unique (viagem_id, codigo)
);

-- ---------- Combustível, caixa e DRE ----------
create table if not exists abastecimentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  embarcacao_id uuid not null references embarcacoes(id),
  viagem_id uuid references viagens(id),
  litros numeric not null,
  preco_litro numeric not null,
  horimetro numeric,
  local text,
  criado_em timestamptz not null default now()
);

create table if not exists lancamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  viagem_id uuid not null references viagens(id) on delete cascade,
  tipo text not null check (tipo in ('receita','custo')),
  categoria text not null,  -- frete | passagem | taxa_seca | diesel | estiva | rancho | taxas | manutencao | tripulacao | transbordo
  valor numeric not null,
  descricao text,
  criado_por uuid references perfis(id),
  criado_em timestamptz not null default now()
);

-- ---------- Segurança: cada empresa só vê os próprios dados ----------
alter table empresas enable row level security;
alter table perfis enable row level security;
alter table embarcacoes enable row level security;
alter table rotas enable row level security;
alter table viagens enable row level security;
alter table cargas enable row level security;
alter table abastecimentos enable row level security;
alter table lancamentos enable row level security;

create or replace function minha_empresa() returns uuid
language sql stable security definer set search_path = public as $$
  select empresa_id from perfis where id = auth.uid()
$$;

create or replace function meu_papel() returns papel_usuario
language sql stable security definer set search_path = public as $$
  select papel from perfis where id = auth.uid()
$$;

-- Leitura/escrita dentro da própria empresa (base para os 4 primeiros usuários).
-- Refinos por papel (ex.: só o dono apaga lançamento) entram como políticas
-- adicionais quando a operação pedir — a estrutura já suporta.
do $$
declare t text;
begin
  foreach t in array array['embarcacoes','rotas','viagens','cargas','abastecimentos','lancamentos']
  loop
    execute format('drop policy if exists %I on %I', t || '_da_empresa', t);
    execute format(
      'create policy %I on %I for all using (empresa_id = minha_empresa()) with check (empresa_id = minha_empresa())',
      t || '_da_empresa', t);
  end loop;
end $$;

drop policy if exists perfis_da_empresa on perfis;
create policy perfis_da_empresa on perfis for select
  using (empresa_id = minha_empresa());

drop policy if exists empresas_leitura on empresas;
create policy empresas_leitura on empresas for select
  using (id = minha_empresa());

-- DRE por viagem pronto para o painel do dono
create or replace view dre_por_viagem as
select
  v.id as viagem_id,
  v.empresa_id,
  coalesce(sum(l.valor) filter (where l.tipo = 'receita'), 0) as receita,
  coalesce(sum(l.valor) filter (where l.tipo = 'custo'), 0) as custo,
  coalesce(sum(l.valor) filter (where l.tipo = 'receita'), 0)
    - coalesce(sum(l.valor) filter (where l.tipo = 'custo'), 0) as lucro
from viagens v
left join lancamentos l on l.viagem_id = v.id
group by v.id, v.empresa_id;
