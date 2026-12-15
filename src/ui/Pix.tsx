import { useEffect, useMemo, useState } from 'react';
import { fmtBRL, type Estado, type Pagamento } from '../lib/domain';
import { payloadPix } from '../lib/pix';
import { Modal, agora } from './comum';

/* Cobrança Pix estática (sem provedor): QR + copia-e-cola com a chave do dono
   (Configurações). O dinheiro cai direto na conta do dono; a confirmação é
   MANUAL — quem recebeu confere no banco e dá a baixa aqui. */

/** QR Code do payload como imagem (gerado no aparelho, funciona offline). */
export function QrPix({ payload, tamanho = 240 }: { payload: string; tamanho?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let vivo = true;
    // qrcode sob demanda: só desce quando alguém abre uma cobrança
    import('qrcode')
      .then((m) => m.default.toDataURL(payload, { width: tamanho * 2, margin: 1, errorCorrectionLevel: 'M' }))
      .then((url) => { if (vivo) setSrc(url); })
      .catch(() => { if (vivo) setSrc(''); });
    return () => { vivo = false; };
  }, [payload, tamanho]);
  if (!src) return <p className="hint">Gerando QR Code…</p>;
  return <img src={src} width={tamanho} height={tamanho} alt="QR Code Pix para pagamento" style={{ display: 'block', margin: '0 auto', maxWidth: '100%' }} />;
}

export interface CobrancaPix {
  titulo: string; // ex.: "Frete NG-7K2P9Q — Arroz → Coari"
  valor: number;
  txid: string; // código da carga/passagem (vai no payload p/ conciliar)
  pago?: Pagamento;
}

/**
 * Modal de cobrança. `aoBaixar(forma)` registra a baixa manual;
 * `aoDesfazer` volta para pendente. Sem chave configurada, orienta o dono.
 */
export function CobrarPixModal({ S, cobranca, podeBaixar, aoBaixar, aoDesfazer, aoFechar, avisar }: {
  S: Estado;
  cobranca: CobrancaPix;
  podeBaixar: boolean;
  aoBaixar: (forma: NonNullable<Pagamento['forma']>) => void;
  aoDesfazer?: () => void;
  aoFechar: () => void;
  avisar: (texto: string, tipo?: 'ok' | 'bad' | 'warn') => void;
}) {
  const cfg = S.config.pix;
  const { payload, erro } = useMemo(() => {
    try {
      return { payload: payloadPix({ ...cfg, valor: cobranca.valor, txid: cobranca.txid }), erro: '' };
    } catch (e) {
      return { payload: '', erro: e instanceof Error ? e.message : 'Não foi possível gerar a cobrança.' };
    }
  }, [cfg, cobranca.valor, cobranca.txid]);
  const pago = cobranca.pago?.status === 'pago';

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      avisar('Código Pix copia-e-cola copiado.', 'ok');
    } catch {
      avisar('Não consegui copiar automaticamente. Selecione o código e copie manualmente.', 'warn');
    }
  };
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(
    `Olá! Segue a cobrança ${cobranca.titulo} no valor de ${fmtBRL(cobranca.valor)}.\nPix copia-e-cola:\n${payload}`,
  )}`;

  return (
    <Modal titulo="💸 Cobrar via Pix" aoFechar={aoFechar}>
      <p style={{ marginTop: 0 }}><b>{cobranca.titulo}</b><br />
        <span style={{ fontSize: 24, fontWeight: 800 }}>{fmtBRL(cobranca.valor)}</span></p>
      {pago ? (
        <div className="alert alert-ok">✅ Baixa registrada{cobranca.pago?.forma ? ` (${cobranca.pago.forma})` : ''}
          {cobranca.pago?.quando ? ` em ${new Date(cobranca.pago.quando).toLocaleString('pt-BR')}` : ''}
          {cobranca.pago?.registradoPor ? ` por ${cobranca.pago.registradoPor}` : ''}.</div>
      ) : erro ? (
        <div className="alert alert-warn">⚠️ {erro}<br />
          <span className="hint">O dono configura a chave Pix em Configurações → Pix (recebimento). Enquanto isso, receba em dinheiro e registre a baixa abaixo.</span></div>
      ) : (
        <>
          <QrPix payload={payload} />
          <p className="hint" style={{ textAlign: 'center' }}>Recebedor: <b>{cfg.nome}</b> · {cfg.cidade}. O cliente lê o QR no app do banco ou usa o copia-e-cola.</p>
          <textarea readOnly value={payload} rows={3} aria-label="Pix copia-e-cola"
            style={{ width: '100%', fontSize: 12, wordBreak: 'break-all' }} onFocus={(e) => e.target.select()} />
          <div className="botoes" style={{ marginTop: 10 }}>
            <button className="btn btn-linha" onClick={copiar}>📋 Copiar código</button>
            <a className="btn btn-linha" href={whatsapp} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
          </div>
          <p className="hint">Pix estático, sem provedor: o app <b>não</b> confirma o pagamento sozinho. Confira o crédito na conta e dê a baixa manual abaixo.</p>
        </>
      )}
      {podeBaixar && !pago && (
        <div className="botoes" style={{ marginTop: 12 }}>
          <button className="btn btn-primario" onClick={() => aoBaixar('pix')}>✅ Recebi via Pix — dar baixa</button>
          <button className="btn btn-linha" onClick={() => aoBaixar('dinheiro')}>Recebi em dinheiro</button>
        </div>
      )}
      {podeBaixar && pago && aoDesfazer && (
        <button className="btn btn-linha perigo" style={{ marginTop: 12 }}
          onClick={() => { if (confirm('Desfazer a baixa e voltar para pendente?')) aoDesfazer(); }}>
          Desfazer baixa
        </button>
      )}
    </Modal>
  );
}

/** Botão padrão "Cobrar Pix / Pago" usado nas listas. */
export function BotaoPix({ pago, aoClicar }: { pago?: Pagamento; aoClicar: () => void }) {
  return pago?.status === 'pago'
    ? <button className="mini" onClick={aoClicar}>✅ Pago</button>
    : <button className="mini" onClick={aoClicar}>💸 Pix</button>;
}

export const baixaManual = (forma: NonNullable<Pagamento['forma']>, usuario: string): Pagamento =>
  ({ status: 'pago', forma, quando: agora(), registradoPor: usuario });
