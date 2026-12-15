# Segurança e dados (Lote A)

## O que este lote muda

1. **Papel como barreira no banco.** O estado da viagem continua um documento
   JSON único (`viagem_estado.dados`), mas a trigger `proteger_viagem_estado`
   agora compara seção por seção e recusa o que o papel não pode alterar:

   | Seção | Quem altera |
   |---|---|
   | `config`, `historico`, `viagemId`, `versao`, chaves novas | dono |
   | `cargas` | dono, conferente, bilheteiro |
   | `passagens` | dono, bilheteiro |
   | `combustivel`, `cenario`, `reguaHoje`, `etapa`, `saida`, `viagemNome` | dono, comandante |
   | `atualizadoEm` | todos (sem voltar para trás, exceto o dono) |

   Criar o estado inicial também é só do dono. Antes, qualquer membro
   autenticado tinha `UPDATE` no documento inteiro e a matriz de papéis era
   só da tela (exceto config/fechamento).

2. **Forma e tamanho validados.** `validar_viagem_estado` (banco) e
   `errosDoEstado`/`estadoValido` (cliente) impõem o mesmo contrato: objeto
   v3, listas, itens com campos e valores válidos, códigos de carga únicos
   na empresa e teto de 10 MB. Estado inválido **não vira demonstração**:
   o cliente mantém a cópia local, bloqueia o envio automático por cima do
   banco e só volta a enviar após restauração explícita de backup válido.
   Backup inválido é recusado na leitura.

3. **Rastreio público.** Códigos novos de carga têm 10 caracteres
   (`NG-XXXXXXXXXX`, 32^10 combinações) e nascem únicos dentro da empresa
   (`novoCodigoUnico`). No banco, `rastrear()`:
   - código fora do formato nem busca;
   - se o mesmo código existir em mais de uma empresa, devolve vazio —
     nunca a encomenda de outra transportadora;
   - limite de tentativas: mais de 10/min pelo mesmo código ou 30/min pela
     mesma origem (IP do `x-forwarded-for`, quando o PostgREST o expõe)
     retorna erro de "muitas tentativas". As tentativas ficam em
     `rastreio_tentativas` (só hashes, limpeza após 1 dia, sem acesso direto
     para `anon`/`authenticated`).

4. **E-mails da equipe.** A policy `perfis_leitura` passa a ser: cada um lê o
   próprio perfil; só o dono lê a equipe inteira. `.gitignore` ignora
   `.env*` (exceto `.env.example`); o `.env.production` já versionado contém
   só chaves públicas, por desenho.

## Ordem de aplicação

1. Publicar o código deste PR (merge na `main`).
2. Aplicar `supabase/migracao-seguranca.sql` no SQL Editor (idempotente).
3. Testar com um usuário de cada papel: alterar a própria seção (passa),
   tentar alterar seção alheia via app/API (o banco recusa), rastrear um
   código novo e um antigo, e abrir a tela Equipe como dono.

Publicar o código antes da migração evita que clientes antigos recebam
recusas que eles não sabem explicar.

## Limitação e próxima etapa

Dentro da própria seção ainda não há regra por item: um conferente pode, via
API, alterar qualquer carga (não só as que ele bipou), e o documento inteiro
continua sendo gravado a cada sincronização. Se a equipe crescer ou o
sistema for vendido para outras transportadoras, a evolução é separar
`cargas` e `passagens` em tabelas com RLS por linha e carimbo por item,
mantendo o JSON apenas para configuração e parâmetros da viagem. Isso é uma
migração maior (modelo + sincronização offline) e deve ser um lote próprio,
com testes de junção entre aparelhos.
