import type React from 'react';
import { useMemo, useState } from 'react';
import { svgCode128 } from '../lib/code128';
import type { Estado, ModuloId, Papel } from '../lib/domain';

export interface ModProps {
  S: Estado;
  /** Empresa logada, ou null na demonstração. Isola dados locais por empresa
      (ex.: snapshots de fechamento nunca misturam demo com dados reais). */
  empresaId: string | null;
  atualizar: (fn: (s: Estado) => Estado) => void;
  papel: Papel;
  pode: (m: ModuloId) => boolean;
  usuario: string;
  avisar: (texto: string, tipo?: 'ok' | 'bad' | 'warn') => void;
  irPara: (m: ModuloId) => void;
  online: boolean;
}

export const agora = () => Date.now();

export function Nota({ curto, longo }: { curto: string; longo: string }) {
  return (
    <div className="consultoria-note">
      <h3>💡 Modo Consultoria — onde está o ganho</h3>
      <div className="cols">
        <p><b>Curto prazo (0–3 meses):</b> {curto}</p>
        <p><b>Longo prazo (3–12 meses):</b> {longo}</p>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>Estimativas de referência para conversa com o armador. Confirme com o histórico real das viagens (tela Histórico) antes de prometer números.</p>
    </div>
  );
}

export function Cabecalho({ titulo, children }: { titulo: string; children?: React.ReactNode }) {
  return (
    <div className="mod-head">
      <h2>{titulo}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

export function SoLeitura({ pode }: { pode: boolean }) {
  if (pode) return null;
  return <div className="alert alert-warn" style={{ marginBottom: 16 }}>👀 <span>Seu perfil só consulta esta tela.</span></div>;
}

export function CodigoBarras({ codigo, altura = 64 }: { codigo: string; altura?: number }) {
  const svg = useMemo(() => {
    try { return svgCode128(codigo, altura); } catch { return ''; }
  }, [codigo, altura]);
  return <div className="barcode" aria-label={`Código de barras ${codigo}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Modal({ titulo, aoFechar, children, largura = 520 }: { titulo: string; aoFechar: () => void; children: React.ReactNode; largura?: number }) {
  return (
    <div className="modal-fundo" onClick={aoFechar} role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="modal" style={{ maxWidth: largura }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo">
          <h3>{titulo}</h3>
          <button className="fechar" onClick={aoFechar} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Barra({ pct, cor, altura }: { pct: number; cor: string; altura?: number }) {
  return <div className="bar" style={altura ? { height: altura } : undefined}><i style={{ width: Math.max(0, Math.min(pct, 100)) + '%', background: cor }} /></div>;
}

export const corFaixa = (ok: boolean, atencao: boolean) => (ok ? 'var(--emerald)' : atencao ? '#f59e0b' : 'var(--coral)');

/** Campo numérico que aceita vírgula ou ponto (teclado pt-BR) e devolve número ou null. */
export function CampoNum({ valor, aoMudar, passo, min, placeholder, desabilitado }: {
  valor: number | null; aoMudar: (v: number | null) => void; passo?: number; min?: number; placeholder?: string; desabilitado?: boolean;
}) {
  void passo; void min;
  const fmt = (v: number | null) => (v == null || Number.isNaN(v) ? '' : String(v).replace('.', ','));
  const [texto, setTexto] = useState(fmt(valor));
  const [ultimo, setUltimo] = useState(valor);
  if (valor !== ultimo) { // mudou por fora (outro aparelho, reset): mostra o novo valor
    setUltimo(valor);
    const atual = texto.trim() === '' ? null : Number(texto.replace(/\./g, '').replace(',', '.'));
    if (atual !== valor) setTexto(fmt(valor));
  }
  return (
    <input type="text" inputMode="decimal" placeholder={placeholder} disabled={desabilitado} value={texto}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.,-]/g, '');
        setTexto(t);
        if (t.trim() === '') { setUltimo(null); aoMudar(null); return; }
        // "1.234,5" ou "1234.5" ou "1234,5"
        const norm = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
        const n = Number(norm);
        if (!Number.isNaN(n)) { setUltimo(n); aoMudar(n); }
      }} />
  );
}

/** Imprime só a etiqueta/bilhete, só o modal aberto, ou a página da tela atual. */
export function imprimir(modo: 'etiqueta' | 'modal' | 'pagina' = 'pagina') {
  const cls = modo === 'pagina' ? null : `imprime-${modo}`;
  if (cls) document.body.classList.add(cls);
  const fim = () => { if (cls) document.body.classList.remove(cls); window.removeEventListener('afterprint', fim); };
  window.addEventListener('afterprint', fim);
  window.print();
  setTimeout(fim, 1500);
}
