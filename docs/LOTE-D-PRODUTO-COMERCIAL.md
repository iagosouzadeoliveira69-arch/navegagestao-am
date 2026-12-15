# Lote D — Produto/comercial: o que foi feito e o que falta decidir

Documento de decisão do dono. Nada aqui foi comprado, contratado ou emitido:
domínio, conta de pagamento e documentos fiscais dependem de escolha e custo
aprovados pelo dono.

## 1. Nível do rio automático (cota do Rio Negro)

**Pesquisa (2026-12-14):**

| Fonte | O que oferece | Limite |
|---|---|---|
| ANA / HidroWeb | API oficial de dados hidrológicos | Exige **credencial solicitada por e-mail** (https://www.snirh.gov.br/hidroweb/acesso-api). Credencial não pode ir embutida num app público: qualquer pessoa extrairia a chave. |
| Porto de Manaus | Cota diária em **tabela HTML** (https://portodemanaus.com.br/nivel-do-rio-negro/) | Sem API; o navegador pode bloquear a leitura direta de outro site (**CORS**). |
| SGB (Serviço Geológico do Brasil) | Boletins de monitoramento | Publicação para leitura humana, não API. |

**O que o app faz agora** (`src/lib/rio.ts` + tela Rio & Seca + Configurações):

- Fonte configurável pelo dono: **manual** (padrão, régua do dia digitada),
  **Porto de Manaus direto** (parser da tabela HTML, com cache de 6 h) ou
  **proxy próprio** (URL configurável; aceita o HTML da página ou JSON
  `{"regua": 19.35, "data": "2026-12-14"}`).
- A busca **não sobrescreve nada sozinha**: mostra a cota, a data da medição e
  a fonte citada; só vira régua do dia quando alguém toca em "Usar". A origem
  da régua fica registrada e exibida na tela.
- Sem internet, com CORS ou com a página mudada, o erro é explicado e a
  **régua manual continua valendo** — nenhum número é inventado.

**Para automático confiável (próximo passo, decisão do dono):**

1. Pedir a credencial da API da ANA/HidroWeb por e-mail (grátis, em nome da
   empresa/dono).
2. Criar um proxy que guarda a credencial fora do app — ex.: **Supabase Edge
   Function** `cota-rio` que chama a ANA (ou lê a página do Porto), extrai a
   cota e devolve JSON com CORS liberado. Esqueleto:

```ts
// supabase/functions/cota-rio/index.ts (exemplo — não implantado)
Deno.serve(async () => {
  const html = await (await fetch('https://portodemanaus.com.br/nivel-do-rio-negro/')).text();
  // extrair data/cota da tabela (mesma lógica de src/lib/rio.ts)
  return Response.json({ regua: 19.35, data: '2026-12-14' }, {
    headers: { 'Access-Control-Allow-Origin': '*' },
  });
});
```

3. Colar a URL da função em Configurações → Nível do rio → Proxy próprio.

## 2. Pix estático sem provedor (feito) × confirmação automática (falta PSP)

**Feito** (`src/lib/pix.ts`, `src/ui/Pix.tsx`): payload BR Code (EMV + CRC16)
com a **chave do dono configurada em Configurações**, QR Code e copia-e-cola
do valor exato, envio pelo WhatsApp e **baixa manual** nas telas Passagens,
Volumes & Entregas e DRE → Recebimentos (já recebido × a receber). O dinheiro
cai direto na conta do dono; não há intermediário nem taxa do app. A chave é
de recebimento: a equipe logada a enxerga nas configurações, mas ninguém
consegue sacar com ela.

**Limite honesto:** o app não sabe que o Pix caiu. Quem confirma é uma pessoa,
olhando o extrato e dando a baixa. Para **confirmação automática** é preciso
contratar um **PSP** (banco/fintech com API Pix — ex.: banco da empresa, Efí,
Asaas, Mercado Pago etc.), que exige conta PJ/PF verificada, credenciais de
API guardadas num servidor (Edge Function) e um **webhook** que o PSP chama a
cada pagamento para o app dar a baixa sozinho e conciliar pelo `txid` (que o
payload já carrega: código da carga/passagem). Custo típico: percentual ou
tarifa por Pix recebido, conforme o PSP — **não contratado**; depende de
escolha e aprovação de custo do dono.

## 3. Leitura de código no iPhone (feito)

O Safari/iOS não tem `BarcodeDetector`. O scanner (`src/ui/Scanner.tsx`)
agora: usa o leitor nativo onde existe (Chrome/Android) e carrega o **ZXing
sob demanda** (import dinâmico — o pacote só desce no aparelho que precisa)
nos demais, incluindo iPhone. Fallbacks mantidos: digitar o código e leitor
USB/Bluetooth (teclado). A tela mostra qual motor está em uso, para
diagnóstico em campo. **Ressalva:** o ZXing por câmera exige HTTPS (o GitHub
Pages já é HTTPS) e permissão de câmera; em aparelho muito antigo a leitura
pode ser mais lenta que o leitor nativo.

## 4. Domínio próprio — plano curto (não comprado)

Hoje o sistema vive no endereço gratuito do GitHub Pages
(`iagosouzadeoliveira69-arch.github.io/navegagestao-am/`). Um domínio próprio
dá credibilidade comercial e endereço curto para clientes rastrearem.

| Opção | Custo estimado | Observações |
|---|---|---|
| `navegagestaoam.com.br` (Registro.br) | ~R$ 40/ano | Registrado no **CPF/CNPJ do dono**; renovação anual; DNS apontado para o GitHub Pages (CNAME) sem custo extra. |
| `navegagestao.com.br` | ~R$ 40/ano (se livre) | Conferir disponibilidade no Registro.br antes de decidir. |
| `.com` internacional | ~US$ 10–15/ano | Em dólar, renovação variável; `.com.br` passa mais confiança local. |

Passos quando o dono aprovar: registrar no Registro.br → apontar DNS
(`www` CNAME para `iagosouzadeoliveira69-arch.github.io` + arquivo `CNAME`
no repositório) → ativar HTTPS no GitHub Pages. A página de apresentação
(`public/apresentacao.html`, servida em `/apresentacao.html`) já está pronta
para ser a cara pública nesse endereço. **Nenhum domínio foi comprado.**

## 5. CT-e / MDF-e — viabilidade (nada emitido)

Emitir documento fiscal de transporte **não é só código**: é credenciamento.

**O que seria exigido da empresa:**

- **CNPJ ativo** com atividade de transporte e **inscrição estadual** (SEFAZ-AM).
- **Certificado digital e-CNPJ ICP-Brasil** (A1 ~R$ 200–400/ano ou A3 com
  token) em nome da empresa.
- **Credenciamento na SEFAZ** para emissão de CT-e (modelo 57) e MDF-e
  (modelo 58) em ambiente de produção, após homologação.
- **Emissor homologado**: ou desenvolver a integração com os webservices da
  SEFAZ (XML assinado, contingência, eventos de cancelamento/encerramento —
  projeto grande e com manutenção fiscal contínua) ou **contratar um emissor
  via API** (custo por documento/mensalidade), que é o caminho realista para
  uma transportadora pequena.
- Regras de negócio próprias: RNTRC/ANTT quando aplicável, seguro de carga,
  e o MDF-e amarrando CT-es/NF-es da viagem (o app já importa NF-e e monta
  manifesto — a base de dados existe).

**Recomendação:** tratar como projeto separado, com contador da empresa
validando enquadramento (Simples, ICMS do frete interestadual etc.) antes de
qualquer contratação. O NavegaGestão já guarda os dados que um emissor
precisaria (remetente, destinatário, peso, cubagem, valor do frete, NF-e
vinculada); a integração futura seria exportar esses dados para o emissor
escolhido e guardar o número/chave do CT-e de volta no volume. **Nenhum
documento foi emitido e nenhuma conta foi criada.**

## 6. Migração de banco

Nenhuma. O estado da viagem é um documento JSON (`viagem_estado.dados`), então
`config.pix`, `config.rio`, `pagamento` e `reguaInfo` entram sem alterar o
schema; estados antigos ganham os padrões na leitura (`migrar`).
