# NavegaGestão AM — Torre de Controle & Eficiência Fluvial

Sistema web (funciona como app no celular) para transportadoras fluviais amazônicas:
recebimento com etiqueta e código de barras, estufagem LIFO, entregas com canhoto
digital, venda de passagens com lotação por trecho, combustível com horímetro,
contingência de seca, DRE por viagem, histórico, rastreio de encomendas e equipe
com login e função de cada pessoa.

Tudo em serviços **gratuitos**: GitHub (código e publicação no GitHub Pages) e
Supabase no plano grátis (login e banco). Nenhum crédito do Lovable é usado.

## Telas
| Tela | O que faz |
|---|---|
| Painel | Ocupação, consumo, lucro e nível do rio contra as metas; previsão de chegada por porto; passageiros por trecho; pendências |
| Recebimento & Bipagem | Cadastra o volume ou lote (catálogo de produtos × quantidade, com alerta/teto contra quantidade absurda), importa o XML da NF-e (peso pela unidade da nota, catálogo e volumes `<vol>`; item sem peso nasce marcado "conferir"), calcula o frete (maior entre peso e cubagem), gera etiqueta com código de barras Code 128 e bipa (leitor USB/Bluetooth ou câmera do celular) |
| Estufagem LIFO | Arrastar ou tocar para posicionar; posição sugerida automática; alerta de ordem LIFO, calado, capacidade de cada zona e equilíbrio bombordo/boreste |
| Volumes & Entregas | Busca, filtros, canhoto com nome, documento, assinatura no dedo e foto; lote divisível (parte para outra zona, entrega parcial com canhoto próprio, avaria/recusa parcial); ocorrências |
| Passagens | Venda com vagas por trecho, preço proporcional ao percurso, bilhete com código, embarque/desembarque, manifesto |
| Combustível | Simulador de rotação e registro real de horímetro e litros (o DRE passa a usar o consumo medido) |
| Rio & Seca | Régua do dia sugere o cenário; calado, taxa de seca e transbordo entram na estufagem e no DRE |
| DRE da Viagem | Receita e custo da viagem; exporta manifesto de cargas e passageiros para Excel |
| Histórico | Fecha a viagem, guarda o resultado e compara lucro por viagem e por estação do rio |
| Rastrear | Cliente consulta a encomenda pelo código, sem login (`?rastreio=CODIGO`) |
| Configurações | Rota, tempos, tarifas, custos, capacidades, cenários, consumo, metas e **catálogo de produtos editável** (peso/cubagem/palavras-chave/teto por produto) da **sua** embarcação; backup |
| Equipe | Dono convida pelo WhatsApp com código; muda função ou bloqueia acesso |

## Quem vê o quê
| Tela | Dono | Comandante | Conferente | Bilheteiro |
|---|---|---|---|---|
| Painel | edita | edita etapa e saída | consulta | consulta |
| Recebimento | ✅ | — | ✅ | ✅ (não embarca) |
| Estufagem | ✅ | consulta | ✅ | — |
| Volumes & Entregas | ✅ | consulta | ✅ | ✅ |
| Passagens | ✅ | consulta | — | ✅ |
| Combustível / Rio & Seca | ✅ | ✅ | — | — |
| DRE | ✅ | — | — | — |
| Histórico | ✅ fecha viagem | consulta | — | — |
| Configurações / Equipe | ✅ | — | — | — |

A tela esconde o que a função não usa, e o **banco também barra, por seção
do estado**: cargas só dono/conferente/bilheteiro, passagens só
dono/bilheteiro, combustível/cenário/etapa só dono/comandante, e
configurações, histórico e fechamento só o dono. Cada empresa só enxerga os
próprios dados (RLS no Supabase), e o rastreio público usa código longo com
limite de tentativas. Detalhes e ordem de aplicação da migração em
`docs/SEGURANCA-LOTE-A.md`.

## Sem sinal no rio
- O app fica guardado no celular na primeira visita (service worker) e abre sem internet.
- Toda alteração é salva no aparelho na hora. Quando o sinal volta, vai para o banco.
- As cópias de vários aparelhos são juntadas **item por item** (cada volume e cada
  passagem tem seu horário): o conferente bipando e o bilheteiro vendendo ao mesmo
  tempo não apagam o trabalho um do outro.

## Endereços
- **App:** https://iagosouzadeoliveira69-arch.github.io/navegagestao-am/
- **Banco:** projeto Supabase "NavegaGestão AM" (região São Paulo, plano grátis).
  As chaves públicas estão em `.env.production` (seguras no navegador; o acesso é
  controlado pelas regras do banco). O esquema completo está em `supabase/schema.sql`.

## Publicação
Cada alteração enviada à branch `main` roda os testes, gera o app e publica na
branch `gh-pages`, que o GitHub Pages serve (workflow `.github/workflows/pages.yml`).
Pull request roda só o CI (lint, testes e build, sem publicar). Um workflow
agendado mantém o Supabase grátis acordado, fechar a viagem guarda um backup
automático no aparelho e cada publicação deixa tag + artefato para rollback —
detalhes em [`docs/OPERACAO.md`](docs/OPERACAO.md).

## Configuração única no Supabase (feita pelo dono da conta)
1. **Supabase:** em *Authentication → Sign In / Providers → Email*, desligue
   **Confirm email** (o e-mail grátis do Supabase só entrega para membros da conta).
2. Em *Authentication → URL Configuration*, coloque o endereço do app em **Site URL**.

## Primeiro uso
1. O dono abre o app, cria a conta e escolhe **Sou o dono** → informa o nome da empresa.
2. Em **Configurações**, ajusta rota, tarifas, custos e capacidades da embarcação.
3. Em **Equipe**, gera um convite para cada função e manda pelo WhatsApp.
4. Cada pessoa abre o link, cria a conta e entra com o código. No celular:
   Chrome → menu **⋮ → Instalar app** (iPhone: Safari → Compartilhar → **Adicionar à Tela de Início**).

## Desenvolvimento
```bash
npm install
npm run dev     # servidor local
npm test        # testes das regras de negócio (vitest)
npm run lint    # oxlint
npm run build   # gera dist/ (com service worker)
```
Regras de negócio: `src/lib/domain.ts` (fonte única). Sincronização: `src/lib/store.ts`.
Telas: `src/ui/`. Sem as variáveis do Supabase, o app roda só em modo demonstração.

## Sincronização offline
Cada aparelho guarda a viagem localmente e junta as cópias item a item ao
recuperar o sinal (relógio lógico por volume, passagem, configuração e grupo
escalar — combustível, etapa, cenário, régua). Trabalho offline não é
descartado: se o banco recusa uma alteração que o papel não pode fazer (só o
dono muda configuração e fecha viagem), só essa parte é revertida, com aviso
na tela. Se a junção estoura a lotação de um trecho ou a capacidade de uma
zona, o app mostra o conflito (com as últimas vendas/cargas) em vez de
cancelar ou mover qualquer coisa sozinho.
Fotos de canhoto sobem para o bucket privado `canhotos` do Supabase Storage
(`src/lib/fotos.ts`) e saem do JSON da viagem; sem o bucket ou sem sinal,
ficam no JSON como antes. **Migração pendente de aprovação/aplicação:**
`supabase/migracao-storage-canhotos.sql` (idempotente; aplicar no SQL Editor).

## Limites conhecidos
- Leitura pela câmera usa o leitor nativo do navegador (Chrome no Android). No iPhone,
  use digitação ou leitor Bluetooth.
- Nível do rio é informado à mão (régua do dia); não há busca automática da cota oficial.
- Não emite documento fiscal (CT-e/MDF-e) nem cobra por Pix/cartão.

## Produto/comercial (Lote D)

- **Pix estático sem provedor**: chave do dono em Configurações gera QR Code e
  copia-e-cola (BR Code/EMV) do frete e da passagem, com baixa manual e
  controle de recebimentos no DRE.
- **Nível do rio**: régua manual (padrão) ou busca da cota com fonte citada —
  Porto de Manaus direto ou proxy próprio; automático confiável pede
  credencial ANA + proxy.
- **iPhone**: scanner de etiqueta via ZXing sob demanda onde não há
  BarcodeDetector (Safari/iOS), mantendo digitação e leitor Bluetooth.
- **Apresentação pública**: `public/apresentacao.html` (servida em
  `/apresentacao.html`).
- Plano de domínio, viabilidade de CT-e/MDF-e e o que falta para confirmação
  automática de Pix: [docs/LOTE-D-PRODUTO-COMERCIAL.md](docs/LOTE-D-PRODUTO-COMERCIAL.md).
- Fotos de canhoto ficam comprimidas e, com a migração de Storage aplicada,
  guardadas como arquivo no servidor (no JSON fica só o caminho). Sem a
  migração, continuam dentro da viagem: feche as viagens com regularidade
  para não pesar o celular. Ver a foto já enviada exige sinal.
