-- NavegaGestão AM — migração: convites com expiração e revogação, sem dono
-- APLICAR MANUALMENTE no Supabase (Dashboard > SQL Editor > colar > Run).
-- Não foi aplicada automaticamente. É idempotente: pode rodar de novo.
--
-- O que muda:
--   1. convites ganham expira_em (7 dias após a criação) e revogado_em;
--   2. criar_convite recusa papel 'dono' e já grava a expiração;
--   3. aceitar_convite recusa convite expirado, revogado ou de dono (legado);
--   4. nova RPC revogar_convite (só o dono, só convite ainda não usado);
--   5. alterar_membro não promove ninguém a dono pelo fluxo comum.

alter table convites add column if not exists expira_em timestamptz;
alter table convites add column if not exists revogado_em timestamptz;

-- convites antigos ainda não usados passam a expirar 7 dias após a criação
update convites
   set expira_em = criado_em + interval '7 days'
 where expira_em is null and usado_por is null;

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

revoke all on function revogar_convite(text) from public, anon;
grant execute on function revogar_convite(text) to authenticated;
