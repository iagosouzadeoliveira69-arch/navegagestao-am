-- NavegaGestão AM — migração Lote A: segurança e dados
-- APLICAR MANUALMENTE no Supabase (Dashboard > SQL Editor > colar > Run),
-- depois de publicar o código deste PR. NÃO foi aplicada automaticamente.
-- É idempotente: pode rodar de novo sem duplicar nada.
--
-- O que muda:
--   1. viagem_estado: forma/tamanho validados no banco (objeto v3, listas,
--      códigos de carga únicos na empresa, teto de 10 MB);
--   2. papel vira barreira no banco, por seção do documento:
--        config/histórico/viagemId/versão ......... só dono
--        cargas ................................... dono, conferente, bilheteiro
--        passagens ................................ dono, bilheteiro
--        combustível/cenário/régua/etapa/saída/nome  dono, comandante
--        chaves desconhecidas ..................... só dono
--      e ninguém (exceto o dono restaurando backup) volta o relógio do
--      estado para trás. Inserir o estado inicial também é só do dono.
--   3. rastreio público: código fora do formato não busca nada; colisão
--      entre empresas devolve vazio (nunca a encomenda de outra); limite de
--      tentativas por código e por origem (IP via cabeçalho, quando houver);
--   4. perfis: cada um lê o próprio perfil; só o dono lê a equipe inteira
--      (e-mails dos colegas deixam de ficar expostos a qualquer membro).
--
-- Tolerância a objetos antigos ausentes: no banco ao vivo a tabela legada
-- public.viagens não existe, e `drop policy if exists ... on <tabela>`
-- falha com 42P01 quando a TABELA não existe (o "if exists" cobre só a
-- policy). Por isso todo drop abaixo é protegido por to_regclass: se a
-- tabela não existir, o comando é pulado sem erro e o efeito final é o
-- mesmo. A migração continua idempotente.
--
-- Limitação conhecida (próxima etapa, se a equipe crescer): o estado segue
-- sendo um documento JSON único. A trigger impede alterar SEÇÕES de outro
-- papel, mas dentro da própria seção (ex.: cargas para o conferente) não há
-- regra por item. A evolução é separar cargas/passagens em tabelas com RLS
-- por linha; ver docs/SEGURANCA-LOTE-A.md.

-- ---------- 0. Limpeza de policies legadas (só se as tabelas existirem) ----------
-- Policy de escrita antiga/permissiva, de versões anteriores do esquema.
-- No banco ao vivo public.viagens não existe; sem a proteção abaixo o
-- drop falharia com 42P01 e abortaria o restante da migração.
do $$ begin
  if to_regclass('public.viagens') is not null then
    execute 'drop policy if exists viagens_escrita on public.viagens';
  end if;
  if to_regclass('public.viagem_estado') is not null then
    execute 'drop policy if exists viagem_estado_escrita on public.viagem_estado';
  end if;
end $$;

-- ---------- 1+2. Validação de forma e proteção por papel ----------
create or replace function validar_viagem_estado(p_dados jsonb) returns void
language plpgsql immutable set search_path = public as $$
declare
  v_item jsonb;
  v_ids text[] := '{}';
begin
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Estado da viagem inválido: não é um objeto.';
  end if;
  if pg_column_size(p_dados) > 10000000 then
    raise exception 'Estado da viagem inválido: maior que o limite de 10 MB.';
  end if;
  if coalesce(p_dados->>'versao', '') <> '3' then
    raise exception 'Estado da viagem inválido: versão desconhecida.';
  end if;
  if coalesce(trim(p_dados->>'viagemId'), '') = '' or coalesce(trim(p_dados->>'viagemNome'), '') = '' then
    raise exception 'Estado da viagem inválido: viagem sem identificação.';
  end if;
  if coalesce(jsonb_typeof(p_dados->'etapa'), '') <> 'number'
     or (p_dados->>'etapa')::numeric <> trunc((p_dados->>'etapa')::numeric)
     or (p_dados->>'etapa')::numeric < 0 or (p_dados->>'etapa')::numeric > 4 then
    raise exception 'Estado da viagem inválido: etapa fora do intervalo.';
  end if;
  if coalesce(p_dados->>'cenario', '') not in ('cheia', 'vazante', 'seca') then
    raise exception 'Estado da viagem inválido: cenário desconhecido.';
  end if;
  if coalesce(jsonb_typeof(p_dados->'atualizadoEm'), '') <> 'number' or (p_dados->>'atualizadoEm')::numeric < 0 then
    raise exception 'Estado da viagem inválido: carimbo de tempo inválido.';
  end if;
  if coalesce(jsonb_typeof(p_dados->'config'), '') <> 'object'
     or coalesce(jsonb_typeof(p_dados->'combustivel'), '') <> 'object' then
    raise exception 'Estado da viagem inválido: configuração/combustível inválidos.';
  end if;
  if coalesce(jsonb_typeof(p_dados->'cargas'), '') <> 'array'
     or coalesce(jsonb_typeof(p_dados->'passagens'), '') <> 'array'
     or coalesce(jsonb_typeof(p_dados->'historico'), '') <> 'array' then
    raise exception 'Estado da viagem inválido: cargas/passagens/histórico precisam ser listas.';
  end if;
  for v_item in select value from jsonb_array_elements(p_dados->'cargas') loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(trim(v_item->>'id'), '') = ''
       or coalesce(trim(v_item->>'nome'), '') = ''
       or coalesce(trim(v_item->>'destino'), '') = ''
       or coalesce(jsonb_typeof(v_item->'peso'), '') <> 'number' or (v_item->>'peso')::numeric < 0
       or coalesce(jsonb_typeof(v_item->'m3'), '') <> 'number' or (v_item->>'m3')::numeric < 0
       or coalesce(v_item->>'status', '') not in ('porto', 'embarcado', 'entregue', 'ocorrencia') then
      raise exception 'Estado da viagem inválido: carga em formato inválido.';
    end if;
    if upper(v_item->>'id') = any (v_ids) then
      raise exception 'Estado da viagem inválido: código de carga duplicado (%).', v_item->>'id';
    end if;
    v_ids := v_ids || upper(v_item->>'id');
  end loop;
  for v_item in select value from jsonb_array_elements(p_dados->'passagens') loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(trim(v_item->>'id'), '') = ''
       or coalesce(trim(v_item->>'nome'), '') = ''
       or coalesce(jsonb_typeof(v_item->'valor'), '') <> 'number' or (v_item->>'valor')::numeric < 0
       or coalesce(v_item->>'status', '') not in ('vendida', 'embarcado', 'desembarcado', 'cancelada') then
      raise exception 'Estado da viagem inválido: passagem em formato inválido.';
    end if;
  end loop;
  for v_item in select value from jsonb_array_elements(p_dados->'historico') loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(trim(v_item->>'id'), '') = '' then
      raise exception 'Estado da viagem inválido: histórico em formato inválido.';
    end if;
  end loop;
end $$;

create or replace function proteger_viagem_estado() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_papel papel_usuario := meu_papel();
  v_secao text;
begin
  if new.empresa_id is distinct from minha_empresa() then
    raise exception 'Sem acesso a esta empresa.';
  end if;
  perform validar_viagem_estado(new.dados);
  if tg_op = 'INSERT' then
    if v_papel is distinct from 'dono' then
      raise exception 'Seu papel (%) não pode criar o estado da viagem; só o dono.', v_papel;
    end if;
  elsif v_papel is distinct from 'dono' then
    -- Relógio do estado não volta para trás (cópia velha não apaga a nova).
    if (new.dados->>'atualizadoEm')::numeric < (old.dados->>'atualizadoEm')::numeric then
      raise exception 'Seu papel (%) não pode gravar uma cópia mais antiga do estado da viagem.', v_papel;
    end if;
    for v_secao in
      select k from (
        select jsonb_object_keys(new.dados) as k
        union
        select jsonb_object_keys(old.dados)
      ) chaves
      where (new.dados->k) is distinct from (old.dados->k)
    loop
      if not (
        (v_secao = 'cargas' and v_papel in ('conferente', 'bilheteiro'))
        or (v_secao = 'passagens' and v_papel = 'bilheteiro')
        or (v_secao in ('combustivel', 'cenario', 'reguaHoje', 'etapa', 'saida', 'viagemNome')
            and v_papel = 'comandante')
        or v_secao = 'atualizadoEm'
      ) then
        raise exception 'Seu papel (%) não pode alterar % no estado da viagem.', v_papel, v_secao;
      end if;
    end loop;
  end if;
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;

do $$ begin
  if to_regclass('public.viagem_estado') is not null then
    execute 'drop trigger if exists viagem_estado_protecao on public.viagem_estado';
    execute 'create trigger viagem_estado_protecao before insert or update on public.viagem_estado '
         || 'for each row execute function proteger_viagem_estado()';
  end if;
end $$;

revoke all on function validar_viagem_estado(jsonb) from public, anon, authenticated;
revoke all on function proteger_viagem_estado() from public, anon, authenticated;

-- ---------- 3. Rastreio público com limite de tentativas ----------
create table if not exists rastreio_tentativas (
  id bigint generated always as identity primary key,
  codigo_hash text not null,
  origem_hash text not null,
  criado_em timestamptz not null default now()
);
create index if not exists rastreio_tentativas_codigo_idx
  on rastreio_tentativas (codigo_hash, criado_em desc);
create index if not exists rastreio_tentativas_origem_idx
  on rastreio_tentativas (origem_hash, criado_em desc);
create index if not exists rastreio_tentativas_criado_idx
  on rastreio_tentativas (criado_em);
alter table rastreio_tentativas enable row level security;
revoke all on table rastreio_tentativas from public, anon, authenticated;

create or replace function rastrear(p_codigo text)
returns table(codigo text, mercadoria text, destino text, status text, empresa text, recebido_por text, entregue_em bigint, viagem text, saida text)
language plpgsql security definer set search_path = public as $$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_origem text;
  v_empresas int;
begin
  -- Origem: primeiro IP do x-forwarded-for quando o PostgREST o expõe;
  -- sem ele, o limite por código continua valendo.
  begin
    v_origem := split_part(
      coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-forwarded-for', ''),
      ',', 1);
  exception when others then
    v_origem := '';
  end;
  insert into rastreio_tentativas (codigo_hash, origem_hash)
  values (md5(v_codigo), md5(coalesce(nullif(trim(v_origem), ''), 'sem-origem')));
  delete from rastreio_tentativas where criado_em < now() - interval '1 day';
  if (select count(*) from rastreio_tentativas
       where codigo_hash = md5(v_codigo) and criado_em > now() - interval '1 minute') > 10
     or (trim(coalesce(v_origem, '')) <> '' and
         (select count(*) from rastreio_tentativas
           where origem_hash = md5(trim(v_origem)) and criado_em > now() - interval '1 minute') > 30) then
    raise exception 'Muitas tentativas de rastreio seguidas. Aguarde um minuto e tente de novo.';
  end if;
  -- Código fora do formato da etiqueta (novos: NG- + 10; antigos mais curtos
  -- continuam valendo) nem chega a buscar.
  if v_codigo !~ '^NG-[A-Z0-9]{4,12}$' then
    return;
  end if;
  -- Colisão entre empresas: devolve vazio em vez da encomenda de outra.
  select count(distinct v.empresa_id) into v_empresas
  from viagem_estado v
  cross join lateral jsonb_array_elements(v.dados->'cargas') c
  where upper(c->>'id') = v_codigo
    and coalesce((c->>'removido')::boolean, false) = false;
  if v_empresas <> 1 then
    return;
  end if;
  return query
    select c->>'id', c->>'nome', c->>'destino', c->>'status', e.nome,
           split_part(coalesce(c->'canhoto'->>'recebidoPor', ''), ' ', 1),
           nullif(c->'canhoto'->>'quando', '')::bigint,
           v.dados->>'viagemNome', v.dados->>'saida'
    from viagem_estado v
    join empresas e on e.id = v.empresa_id
    cross join lateral jsonb_array_elements(v.dados->'cargas') c
    where upper(c->>'id') = v_codigo
      and coalesce((c->>'removido')::boolean, false) = false
    limit 1;
end $$;

revoke all on function rastrear(text) from public;
grant execute on function rastrear(text) to anon, authenticated;

-- ---------- 4. Perfis: e-mail só para o próprio dono e para o dono ----------
do $$ begin
  if to_regclass('public.perfis') is not null then
    execute 'drop policy if exists perfis_leitura on public.perfis';
    execute 'create policy perfis_leitura on public.perfis for select to authenticated '
         || 'using (id = auth.uid() or (empresa_id = minha_empresa() and meu_papel() = ''dono''))';
  end if;
end $$;
