-- NavegaGestão AM — migração: fotos de canhoto no Supabase Storage
-- ⚠️ PENDENTE DE APROVAÇÃO: NÃO foi aplicada no banco ao vivo.
-- Para aplicar (só o dono/responsável): Supabase Dashboard > SQL Editor >
-- cole tudo > Run. É idempotente: pode rodar de novo sem duplicar nada.
--
-- O que muda:
--   1. cria o bucket PRIVADO "canhotos" (fotos de entrega, até 2 MB cada,
--      só JPEG/PNG/WebP);
--   2. cada empresa só lê/escreve na própria pasta do bucket: o app grava em
--      "<empresa_id>/<carga_id>/foto-<quando>.jpg" e a policy confere a
--      primeira pasta contra minha_empresa() (função já existente no schema);
--   3. nada muda nas tabelas: no JSON da viagem fica só o caminho da foto
--      (canhoto.fotoRef). Enquanto esta migração não é aplicada, o app
--      mantém a foto dentro do JSON como antes (fallback) e tenta o envio
--      de novo depois — nenhum dado se perde.
--
-- Depois de aplicar, conferir no app: entregar uma carga com foto, esperar
-- sincronizar e abrir o canhoto em outro aparelho (a foto deve aparecer).
-- Fotos antigas, já dentro do JSON, sobem sozinhas na próxima sincronização
-- de cada aparelho que as tiver.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('canhotos', 'canhotos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Leitura: só quem é da empresa dona da pasta (URL assinada pelo app)
drop policy if exists canhotos_leitura on storage.objects;
create policy canhotos_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'canhotos'
    and (storage.foldername(name))[1] = minha_empresa()::text
  );

-- Envio: idem (o app usa upsert no mesmo caminho ao reenviar)
drop policy if exists canhotos_envio on storage.objects;
create policy canhotos_envio on storage.objects for insert to authenticated
  with check (
    bucket_id = 'canhotos'
    and (storage.foldername(name))[1] = minha_empresa()::text
  );

drop policy if exists canhotos_atualizacao on storage.objects;
create policy canhotos_atualizacao on storage.objects for update to authenticated
  using (
    bucket_id = 'canhotos'
    and (storage.foldername(name))[1] = minha_empresa()::text
  )
  with check (
    bucket_id = 'canhotos'
    and (storage.foldername(name))[1] = minha_empresa()::text
  );

-- Apagar: só o dono (limpeza de fotos de viagens antigas)
drop policy if exists canhotos_exclusao on storage.objects;
create policy canhotos_exclusao on storage.objects for delete to authenticated
  using (
    bucket_id = 'canhotos'
    and (storage.foldername(name))[1] = minha_empresa()::text
    and meu_papel() = 'dono'
  );
