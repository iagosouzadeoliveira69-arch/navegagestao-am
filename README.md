# NavegaGestão AM — Torre de Controle & Eficiência Fluvial

Sistema web para transportadoras fluviais amazônicas (barcos mistos, recreios e balsas):
painel executivo, estufagem LIFO com arrastar-e-soltar, rastreabilidade de volumes,
simulador de combustível, contingência de seca e DRE por viagem — com **4 perfis de
usuário** (dono, comandante, conferente e bilheteiro) e crescimento previsto para
tripulantes, agentes locais e clientes.

**Stack:** React + Vite + TypeScript + Tailwind CSS (a mesma base dos projetos Lovable),
Supabase (PostgreSQL + Auth + RLS) e PWA instalável no celular.
Sem Supabase configurado, o app roda 100% local no navegador (demonstração e uso
offline no rio), salvando em `localStorage`.

## Estrutura
```
├── src/
│   ├── App.tsx            ← interface: 6 módulos + troca de perfil
│   └── lib/
│       ├── domain.ts      ← regras de negócio (LIFO, calado, consumo, DRE, papéis)
│       └── supabase.ts    ← cliente Supabase (opcional, via variáveis de ambiente)
├── supabase/schema.sql    ← tabelas, papéis, RLS por empresa e view de DRE
├── docs/PAPEIS-E-GANHOS.md← o que cada função ganha com o sistema
├── public/                ← manifest PWA, service worker e ícones (instalar no celular)
└── prototipo.html         ← protótipo original em arquivo único (referência)
```

## Rodar localmente
```bash
npm install
npm run dev
```

## Vínculo GitHub → Lovable → Supabase (sem gastar créditos de IA)
> ⚠️ No Lovable, **gerar ou editar código pela IA consome créditos**. Este repositório
> já vem com o código pronto justamente para você **não** precisar pedir geração:
> conectar o GitHub e publicar não exige mensagem para a IA.

1. **GitHub** — este repositório é a fonte da verdade. Toda melhoria entra aqui primeiro.
2. **Lovable** — abra o Lovable, crie/abra um projeto e conecte este repositório em
   **Settings → GitHub** (sincronização de duas vias). O código aparece no projeto
   sem consumir créditos de geração. Para publicar: botão **Publish** do Lovable.
3. **Supabase** — no projeto do Lovable, ative o banco (Lovable Cloud) **ou** crie um
   projeto grátis em supabase.com. Depois rode `supabase/schema.sql` no SQL Editor e
   cadastre `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` nas variáveis de ambiente
   (ver `.env.example`). A partir daí, os 4 usuários entram com login próprio e
   trabalham na mesma viagem, cada um com seu papel.
4. **Celular** — abra o link publicado (Lovable ou GitHub Pages) no Chrome do
   Android → menu **⋮ → Instalar app / Adicionar à tela inicial**. Vira um app com
   ícone próprio, tela cheia e abertura offline. No iPhone: Safari → Compartilhar →
   **Adicionar à Tela de Início**.

## Publicar grátis no GitHub Pages (alternativa ao Lovable)
O `vite.config.ts` já usa `base: './'`. Gere o build (`npm run build`) e publique a
pasta `dist/`, ou ative um workflow de Pages no repositório. O link fica
`https://SEU-USUARIO.github.io/navegagestao-am/`.

## Papéis e ganhos
Resumo em `docs/PAPEIS-E-GANHOS.md`: dono enxerga margem por viagem; comandante decide
calado e rotação com número; conferente elimina remanejamento e extravio; bilheteiro
vende sem superlotar. Novos usuários entram com papel próprio, sem retrabalho.
