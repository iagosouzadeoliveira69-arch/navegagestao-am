#!/usr/bin/env bash
# Keep-alive do Supabase (plano grátis pausa projeto ocioso por ~1 semana).
#
# Faz UMA consulta leve e somente leitura (limit=0, sem trazer dado nenhum)
# usando a URL e a chave PÚBLICA (publishable/anon) que já estão no repo em
# .env.production — a mesma que vai no navegador; quem protege os dados é o
# RLS. Nunca use a chave service_role aqui.
#
# Opcional: se os segredos SUPABASE_URL / SUPABASE_ANON_KEY existirem no
# repositório (Settings > Secrets and variables > Actions), eles têm
# prioridade sobre o .env.production. Ver docs/OPERACAO.md.
#
# A chave nunca é impressa: vai para o curl pela entrada padrão (-K -),
# fora da linha de comando, e é mascarada nos logs do GitHub Actions.
set -u

arquivo_env="${KEEPALIVE_ENV_FILE:-.env.production}"
url="${SUPABASE_URL:-}"
chave="${SUPABASE_ANON_KEY:-}"

ler_env() { # $1 = nome da variável no arquivo .env
  [ -f "$arquivo_env" ] || return 0
  sed -n "s/^$1=//p" "$arquivo_env" | head -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//"
}

[ -n "$url" ] || url="$(ler_env VITE_SUPABASE_URL)"
[ -n "$chave" ] || chave="$(ler_env VITE_SUPABASE_ANON_KEY)"
url="${url%/}"

if [ -z "$url" ] || [ -z "$chave" ]; then
  echo "::error::Keep-alive: URL/chave pública do Supabase não encontradas (segredos SUPABASE_URL/SUPABASE_ANON_KEY ou $arquivo_env). Nada foi consultado."
  exit 1
fi
case "$url" in
  https://*) ;;
  *)
    echo "::error::Keep-alive: a URL do Supabase precisa começar com https:// (confira $arquivo_env ou o segredo SUPABASE_URL)."
    exit 1
    ;;
esac

# Mascara a chave nos logs do Actions (fora do Actions, não imprime nada).
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  echo "::add-mask::$chave"
fi

host="$(printf '%s' "$url" | sed -e 's#^https://##' -e 's#/.*$##')"
tentativas="${KEEPALIVE_TENTATIVAS:-3}"
espera="${KEEPALIVE_ESPERA_SEGUNDOS:-10}"
codigo="000"

tentativa=1
while [ "$tentativa" -le "$tentativas" ]; do
  # limit=0: toca o banco (conta como atividade) sem baixar nenhum registro.
  codigo="$(printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$chave" "$chave" \
    | curl -sS -K - -o /dev/null -w '%{http_code}' --max-time 20 \
        "$url/rest/v1/viagem_estado?select=empresa_id&limit=0" 2>/dev/null || echo 000)"
  case "$codigo" in
    200)
      echo "Keep-alive OK: $host respondeu HTTP 200 à consulta leve. Projeto acordado."
      exit 0
      ;;
    401|403)
      echo "::warning::Keep-alive: $host respondeu HTTP $codigo. O projeto está acordado (a consulta chegou ao banco), mas a chave pública não tem acesso de leitura a viagem_estado — esperado com RLS. Se um dia trocar a chave, confira .env.production."
      exit 0
      ;;
    429)
      echo "::warning::Keep-alive: $host respondeu HTTP 429 (limite de requisições). O projeto está acordado; nada a fazer."
      exit 0
      ;;
    404)
      echo "::error::Keep-alive: $host respondeu HTTP 404. A tabela viagem_estado não foi encontrada — confira se a URL aponta para o projeto NavegaGestão AM e se supabase/schema.sql foi aplicado."
      exit 1
      ;;
    *)
      echo "Keep-alive: tentativa $tentativa/$tentativas — $host respondeu HTTP $codigo."
      ;;
  esac
  if [ "$tentativa" -lt "$tentativas" ]; then sleep "$espera"; fi
  tentativa=$((tentativa + 1))
done

echo "::error::Keep-alive FALHOU: $host não respondeu (último HTTP $codigo). O projeto pode estar PAUSADO no plano grátis. Para voltar: abra supabase.com/dashboard, selecione o projeto NavegaGestão AM e clique em Restore/Unpause; depois rode este workflow de novo (Actions > Keep-alive do Supabase > Run workflow). Se não estiver pausado, confira a URL/chave pública em .env.production."
exit 1
