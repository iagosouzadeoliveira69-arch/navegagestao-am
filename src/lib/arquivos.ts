import { STATUS_LABEL, cargasAtivas, migrar, valorFreteCarga, type Estado, type ResumoViagem } from './domain';
import type { SnapshotFechamento } from './snapshots';

/* Exportações para Excel (CSV com ; e vírgula decimal, como o Excel em pt-BR
   abre direto) e backup completo em JSON. */

export function baixar(nome: string, conteudo: string, tipo = 'text/plain') {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const cel = (v: unknown) => {
  if (v == null) return '';
  if (typeof v === 'number') return String(Math.round(v * 100) / 100).replace('.', ',');
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (linhas: unknown[][]) => '﻿' + linhas.map((l) => l.map(cel).join(';')).join('\r\n');
const dataArquivo = () => new Date().toISOString().slice(0, 10);

export function csvManifestoCargas(s: Estado) {
  const linhas: unknown[][] = [['Código', 'Mercadoria', 'Tipo', 'Destino', 'Recebedor', 'Telefone', 'Remetente', 'Peso (kg)', 'Cubagem (m³)', 'Frete (R$)', 'Situação', 'Ocorrência', 'Recebido por', 'Entregue em']];
  for (const c of cargasAtivas(s)) {
    linhas.push([c.id, c.nome, c.tipo, c.destino, c.recebedor, c.telefone, c.remetente, c.peso, c.m3, valorFreteCarga(s, c), STATUS_LABEL[c.status].replace(/^\S+\s/, ''), c.ocorrencia, c.canhoto?.recebidoPor, c.canhoto ? new Date(c.canhoto.quando).toLocaleString('pt-BR') : '']);
  }
  baixar(`manifesto-cargas-${s.viagemNome.replace(/\s+/g, '-')}-${dataArquivo()}.csv`, csv(linhas), 'text/csv;charset=utf-8');
}

export function csvPassageiros(s: Estado) {
  const linhas: unknown[][] = [['Bilhete', 'Passageiro', 'Documento', 'Embarque', 'Desembarque', 'Acomodação', 'Valor (R$)', 'Situação', 'Vendido por']];
  for (const p of s.passagens) linhas.push([p.id, p.nome, p.documento, p.origem, p.destino, p.tipo, p.valor, p.status, p.vendidoPor]);
  baixar(`passageiros-${s.viagemNome.replace(/\s+/g, '-')}-${dataArquivo()}.csv`, csv(linhas), 'text/csv;charset=utf-8');
}

export function csvHistorico(h: ResumoViagem[]) {
  const linhas: unknown[][] = [['Viagem', 'Fechada em', 'Cenário', 'Rota', 'Receita', 'Custos', 'Lucro', 'Margem (%)', 'Ocupação (%)', 'Peso (t)', 'Volumes', 'Entregues', 'Ocorrências', 'Passageiros', 'Diesel (L)', 'Diesel medido?']];
  for (const v of h) linhas.push([v.nome, new Date(v.fechadaEm).toLocaleDateString('pt-BR'), v.cenario, v.rota, v.receita, v.custos, v.lucro, v.margem, v.ocupacao, v.pesoT, v.volumes, v.entregues, v.ocorrencias, v.passageiros, v.litros, v.dieselReal ? 'sim' : 'estimado']);
  baixar(`historico-viagens-${dataArquivo()}.csv`, csv(linhas), 'text/csv;charset=utf-8');
}

export function backupJSON(s: Estado) {
  baixar(`navegagestao-backup-${dataArquivo()}.json`, JSON.stringify(s), 'application/json');
}

/** Baixa o snapshot guardado antes do fechamento, no mesmo formato do backup
    completo: dá para restaurar depois em Configurações > Restaurar backup. */
export function backupSnapshotJSON(snapshot: SnapshotFechamento) {
  const quando = new Date(snapshot.criadoEm).toISOString().slice(0, 10);
  const viagem = snapshot.viagemNome.replace(/\s+/g, '-');
  baixar(`navegagestao-snapshot-${viagem}-${quando}.json`, JSON.stringify(snapshot.estado), 'application/json');
}

export async function lerBackup(arquivo: File): Promise<Estado> {
  const texto = await arquivo.text();
  const dados = JSON.parse(texto);
  if (!dados || typeof dados !== 'object' || !Array.isArray(dados.cargas)) throw new Error('Arquivo não é um backup do NavegaGestão.');
  return migrar(dados);
}
