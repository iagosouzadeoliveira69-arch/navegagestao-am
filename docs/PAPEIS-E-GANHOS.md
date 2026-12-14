# Papéis, permissões e ganhos — NavegaGestão AM

O sistema nasce para **4 pessoas** operando a mesma viagem e cresce sem retrabalho:
novos usuários entram com um papel, e cada papel só vê e altera o que faz sentido
para a sua função. A segurança de verdade fica no banco (Supabase RLS por empresa);
a interface apenas esconde o que o papel não usa.

## Os 4 papéis iniciais

### 👑 Dono / Gestor
- **Vê e altera:** tudo (painel, estufagem, volumes, combustível, seca, DRE).
- **Ganho imediato:** margem e ocupação antes de soltar as amarras; fim da viagem
  no prejuízo descoberto só no fechamento do mês; taxa de seca calculada, não chutada.
- **Ganho com o tempo:** histórico por rota e estação para precificar frete, negociar
  diesel, sustentar crédito e decidir investimento em frota com número na mão.
- **Dor que resolve:** "não sei se a viagem deu lucro" e "o dinheiro some entre o
  porto e o caixa".

### 🧭 Comandante
- **Vê:** painel, estufagem (consulta), combustível, seca. **Altera:** etapa da
  viagem, simulador de consumo, cenário do rio.
- **Ganho imediato:** calado, equilíbrio bombordo/boreste e cenário hidrológico na
  tela — decide carga e rotação com número, não com olhômetro; menos risco de
  encalhe, menos diesel queimado à toa, chegada mais previsível.
- **Ganho com o tempo:** registro de viagens, horímetro e consumo vira prova de boa
  gestão e base para manutenção preventiva (e para o comandante ser valorizado).
- **Dor que resolve:** pressão para sair sobrecarregado sem respaldo técnico e culpa
  por atraso que era da estufagem ou do rio.

### 📦 Conferente / Gestor de Mercadorias
- **Vê e altera:** estufagem LIFO e volumes/entregas; consulta o painel.
- **Ganho imediato:** arrastar-e-soltar com alerta LIFO elimina o remanejamento de
  porão em cada escala (40–90 min por parada), a avaria por manuseio repetido e a
  discussão "entregou ou não entregou" — baixa com canhoto na hora.
- **Ganho com o tempo:** produtividade medida por escala e histórico de ocorrências
  protegem o conferente de acusação injusta e viram argumento de valorização.
- **Dor que resolve:** caderno de encomendas, carga misturada por destino e extravio
  sem registro.

### 🎟️ Bilheteiro / Agente
- **Vê:** painel (lotação e previsão) e volumes. **Altera:** status de volumes do
  seu porto.
- **Ganho imediato:** sabe quantas vagas restam por trecho e a previsão de chegada
  para vender sem superlotar e avisar quem espera no porto.
- **Ganho com o tempo:** vendas e encomendas registradas por agente viram comissão
  justa e carteira de clientes da linha.
- **Dor que resolve:** vender lugar que não existe e não saber responder "que horas
  a balsa chega?".

## Crescimento: próximos papéis (já previstos no banco)
- **Tripulante** — checklist de bordo, ocorrências, passagem de serviço.
- **Agente local** (cada município) — só os volumes e passageiros do seu porto.
- **Cliente embarcador** — rastreio da própria encomenda por código, sem ver o resto.
- **Contador** — leitura do DRE e dos lançamentos, sem alterar operação.

## Matriz rápida
| Módulo | Dono | Comandante | Conferente | Bilheteiro |
|---|---|---|---|---|
| Painel | ✅ edita | ✅ etapa e saída | 👀 | 👀 |
| Recebimento & Bipagem | ✅ | — | ✅ | ✅ (não embarca) |
| Estufagem LIFO | ✅ | 👀 | ✅ | — |
| Volumes & Entregas | ✅ | 👀 | ✅ | ✅ |
| Passagens | ✅ | 👀 | — | ✅ |
| Combustível | ✅ | ✅ | — | — |
| Rio & Seca | ✅ | ✅ | — | — |
| DRE da Viagem | ✅ | — | — | — |
| Histórico / fechar viagem | ✅ | 👀 | — | — |
| Rastrear | ✅ | ✅ | ✅ | ✅ |
| Configurações / Equipe | ✅ | — | — | — |

## Como os 4 entram (já funcionando)
1. Dono cria a conta e a empresa no app (vira Dono).
2. Em **Equipe**, gera um código de convite para cada função e envia pelo WhatsApp.
3. Cada pessoa cria a conta e entra com o código: o papel vem do banco, não dá
   para trocar pela tela.
4. Sem sinal no rio: o app abre offline, guarda tudo no aparelho e sincroniza
   quando o sinal volta, juntando as alterações de cada pessoa item por item.
