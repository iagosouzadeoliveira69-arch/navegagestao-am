import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Canhoto as TCanhoto, Carga } from '../lib/domain';
import { fmtNum } from '../lib/domain';
import { CampoNum, Modal, imprimir } from './comum';

/* Canhoto digital: nome de quem recebeu, documento, assinatura no dedo e
   foto opcional do volume entregue. Imagens são reduzidas para caber no
   aparelho e na sincronização mesmo com internet fraca. */

async function comprimirFoto(arquivo: File, largura = 480, qualidade = 0.6): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = falha;
      i.src = url;
    });
    const escala = Math.min(1, largura / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala);
    c.height = Math.round(img.height * escala);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', qualidade);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Assinatura({ aoMudar }: { aoMudar: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef(false);
  const temTraco = useRef(false);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0a1f33';
  }, []);

  const ponto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * ref.current!.width, y: ((e.clientY - r.top) / r.height) * ref.current!.height };
  };

  return (
    <div>
      <canvas ref={ref} width={480} height={160} className="assinatura"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          desenhando.current = true;
          const p = ponto(e);
          const ctx = ref.current!.getContext('2d')!;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!desenhando.current) return;
          const p = ponto(e);
          const ctx = ref.current!.getContext('2d')!;
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          temTraco.current = true;
        }}
        onPointerUp={() => {
          desenhando.current = false;
          if (temTraco.current) aoMudar(ref.current!.toDataURL('image/jpeg', 0.5));
        }} />
      <button type="button" className="btn btn-linha" onClick={() => {
        const c = ref.current!;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        temTraco.current = false;
        aoMudar(null);
      }}>Limpar assinatura</button>
    </div>
  );
}

export function CanhotoModal({ carga, usuario, aoConfirmar, aoFechar }: {
  carga: Carga; usuario: string; aoConfirmar: (c: TCanhoto, quantidade: number) => void; aoFechar: () => void;
}) {
  const [nome, setNome] = useState(carga.recebedor?.startsWith('Retirada') ? '' : carga.recebedor ?? '');
  const [doc, setDoc] = useState('');
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const totalLote = carga.quantidade ?? 1;
  const [qtdEntregue, setQtdEntregue] = useState<number | null>(totalLote);

  return (
    <Modal titulo={`Canhoto de entrega — ${carga.id}`} aoFechar={aoFechar}>
      <p className="hint" style={{ marginTop: 0 }}><b>{carga.nome}</b> · {carga.destino} · {fmtNum(carga.peso)} kg</p>
      <div className="form-grid">
        {totalLote > 1 && (
          <label className="cheio">Quantidade entregue agora ({carga.unidade ?? 'unidades'} de {fmtNum(totalLote)})
            <CampoNum valor={qtdEntregue} aoMudar={setQtdEntregue} placeholder={String(totalLote)} />
          </label>
        )}
        <label>Quem recebeu<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome de quem está recebendo" /></label>
        <label>Documento (opcional)<input value={doc} onChange={(e) => setDoc(e.target.value)} placeholder="RG ou CPF" /></label>
      </div>
      <p className="rotulo">Assinatura (com o dedo)</p>
      <Assinatura aoMudar={setAssinatura} />
      <p className="rotulo">Foto da entrega (opcional)</p>
      <input type="file" accept="image/*" capture="environment" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try { setFoto(await comprimirFoto(f)); } catch { setAviso('Não foi possível ler a foto.'); }
      }} />
      {foto && <img src={foto} alt="Foto da entrega" className="foto-previa" />}
      {aviso && <div className="alert alert-bad" style={{ marginTop: 10 }}>{aviso}</div>}
      <button className="btn btn-primario" style={{ width: '100%', marginTop: 14 }} onClick={() => {
        if (!nome.trim()) { setAviso('Informe o nome de quem recebeu.'); return; }
        if (!assinatura && !foto) { setAviso('Colha a assinatura ou tire uma foto da entrega como prova.'); return; }
        const qtd = qtdEntregue ?? totalLote;
        if (!(qtd > 0) || qtd > totalLote) { setAviso(`Quantidade entregue precisa estar entre 1 e ${fmtNum(totalLote)}.`); return; }
        aoConfirmar({ recebidoPor: nome.trim(), documento: doc.trim() || undefined, quando: Date.now(), assinatura: assinatura ?? undefined, foto: foto ?? undefined, registradoPor: usuario }, qtd);
      }}>✅ Confirmar entrega</button>
    </Modal>
  );
}

export function VerCanhoto({ carga, aoFechar }: { carga: Carga; aoFechar: () => void }) {
  const c = carga.canhoto!;
  return (
    <Modal titulo={`Canhoto — ${carga.id}`} aoFechar={aoFechar}>
      <p><b>{carga.nome}</b> · {carga.destino}</p>
      {c.quantidade != null && <p className="hint">Quantidade entregue neste canhoto: <b>{fmtNum(c.quantidade)} {carga.unidade ?? 'unidades'}</b>{carga.lotePaiId ? ` (parte do lote ${carga.lotePaiId})` : ''}.</p>}
      <p className="hint">Recebido por <b>{c.recebidoPor}</b>{c.documento ? ` (doc. ${c.documento})` : ''} em {new Date(c.quando).toLocaleString('pt-BR')}{c.registradoPor ? ` · registrado por ${c.registradoPor}` : ''}.</p>
      {c.assinatura && <img src={c.assinatura} alt="Assinatura" className="foto-previa" />}
      {c.foto && <img src={c.foto} alt="Foto da entrega" className="foto-previa" />}
      <button className="btn btn-linha" style={{ marginTop: 10 }} onClick={() => imprimir('modal')}>🖨️ Imprimir comprovante</button>
    </Modal>
  );
}
