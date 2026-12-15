# Operação do sistema — CI, keep-alive, backup e rollback

Guia curto de como o NavegaGestão AM é testado, publicado e recuperado.
Tudo em serviços gratuitos (GitHub Actions + Pages + Supabase free).

## 1. CI em pull request (`.github/workflows/ci.yml`)

Todo pull request para a `main` roda, **sem publicar nada**:

1. `npm ci` (instala exatamente o `package-lock.json`);
2. `npm run lint` (oxlint);
3. `npm test` (vitest);
4. `npm run build` (typecheck `tsc -b` + build do Vite).

A publicação continua só no `.github/workflows/pages.yml`, em push na `main`
ou manualmente (*Actions → Publicar no GitHub Pages → Run workflow*).
O CI não usa segredo nenhum (o build usa só as chaves públicas de
`.env.production`), então PR de fork roda com segurança. As Actions são
fixadas por SHA completo, com a versão em comentário.

> Para o CI virar trava de verdade, o dono pode ligar em
> *Settings → Branches → Branch protection rule (main) → Require status
> checks → "Lint, testes e build"*. Sem isso, ele avisa, mas não bloqueia.

## 2. Keep-alive do Supabase (`.github/workflows/supabase-keepalive.yml`)

O plano grátis do Supabase **pausa projeto sem atividade por cerca de uma
semana**. O workflow roda 2x ao dia (03:17 e 15:17 UTC) e faz uma consulta
leve e somente leitura (`viagem_estado` com `limit=0`, sem baixar dado
nenhum) usando a URL e a chave **pública** (publishable/anon) que já estão
em `.env.production` — a mesma do navegador; quem protege os dados é o RLS.
A chave nunca aparece nos logs (vai ao `curl` pela entrada padrão e é
mascarada). **Nunca** cadastre a chave `service_role` neste workflow.

- **Só vale depois de entrar na `main`**: workflow agendado só roda a partir
  da branch padrão. Para testar na hora: *Actions → Keep-alive do Supabase →
  Run workflow*.
- **Opcional**: cadastrar os segredos `SUPABASE_URL` e `SUPABASE_ANON_KEY`
  em *Settings → Secrets and variables → Actions* faz o script preferir os
  segredos ao `.env.production` (útil se um dia a chave sair do repo).
- **Se falhar** (job vermelho com "pode estar PAUSADO"): abra
  <https://supabase.com/dashboard>, selecione o projeto **NavegaGestão AM**,
  clique em **Restore/Unpause** e rode o workflow de novo. HTTP 401/403 no
  log **não** é falha: significa que o projeto respondeu (acordado) e o RLS
  barrou a leitura anônima, como esperado.
- Limite do GitHub: em repositório público sem nenhuma atividade por 60
  dias, o GitHub desliga os agendamentos. Qualquer commit/PR religa; o
  e-mail de aviso do GitHub também tem o botão de reativar.

## 3. Backup automático antes de fechar a viagem

Ao confirmar o fechamento (tela **Histórico**), o app guarda primeiro um
**snapshot completo** do estado neste aparelho, isolado por empresa (a
demonstração tem gaveta própria e nunca mistura com dados reais):

- **Retenção**: últimos **3 fechamentos**, por até **180 dias**.
- **Onde ver**: *Configurações → Backup e dados → Backups automáticos de
  fechamento* — dá para **baixar** (JSON no mesmo formato do backup
  completo), **restaurar** e **apagar**.
- **Restaurar** reabre a viagem como "(reaberta)", substituindo a viagem
  atual e mantendo o histórico das viagens já fechadas. Baixe o backup
  completo da viagem atual antes, se ela tiver dados importantes.
- Se faltar espaço no aparelho, o snapshot é guardado **sem as fotos e
  assinaturas dos canhotos** (o aviso diz isso). Se não couber de jeito
  nenhum, o app **não fecha em silêncio**: oferece baixar o backup completo
  e só fecha com confirmação.
- O snapshot fica **só neste aparelho**. Para guardar fora do celular, baixe
  o arquivo de vez em quando (é o mesmo cuidado do backup manual).

## 4. Rollback da publicação (voltar uma versão)

Cada publicação na `main` deixa duas marcas:

- **Tag** `publicado-<sha>` no commit publicado (ex.: `publicado-a51cd21`);
- **Artefato** `navegagestao-dist-<sha>` com o `dist/` pronto, guardado por
  **30 dias** na página da execução (*Actions → execução → Artifacts*).

**Jeito simples de voltar** (republicar uma versão anterior):

1. *Actions → Publicar no GitHub Pages → Run workflow*;
2. no campo de branch/tag, escolha a tag `publicado-<sha>` da versão boa;
3. *Run workflow*. Ele testa, gera e publica exatamente aquela versão.

Alternativas:

- **Reverter o commit** na `main` (PR de revert) e deixar a publicação
  normal acontecer — melhor quando a correção vai ficar.
- **Artefato**: baixar o `navegagestao-dist-<sha>`, descompactar e publicar
  o conteúdo na branch `gh-pages`. Só em emergência, sem GitHub Actions.

Lembrete: rollback troca o **app** publicado; não desfaz dado nenhum no
Supabase. Para dado, o caminho é o backup/snapshot da seção 3.
