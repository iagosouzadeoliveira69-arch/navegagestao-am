import { useEffect, useRef, useState } from 'react';
import { Modal } from './comum';

/* Leitura de etiqueta pela câmera do celular.
   1) BarcodeDetector nativo (Chrome no Android): rápido, sem baixar nada.
   2) ZXing carregado SOB DEMANDA (import dinâmico) onde não há nativo —
      é o caminho do iPhone/Safari, que não tem BarcodeDetector. O pacote
      só desce quando alguém abre o scanner num aparelho sem leitor nativo.
   3) Fallback sempre disponível: digitar o código ou leitor USB/Bluetooth
      (funciona como teclado) — a tela de bipagem mantém o campo de texto. */

interface Detector { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector;

const temNativo = () => typeof window !== 'undefined' && 'BarcodeDetector' in window;
const temCamera = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** Há câmera utilizável? (nativo ou ZXing sob demanda). Sem câmera, a tela
    avisa e resta digitar/leitor Bluetooth. */
export const cameraDisponivel = () => temCamera();

export function Scanner({ aoLer, aoFechar }: { aoLer: (codigo: string) => void; aoFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState('');
  const [motor, setMotor] = useState('');
  const aoLerRef = useRef(aoLer);
  aoLerRef.current = aoLer;

  useEffect(() => {
    let parar = false;
    let stream: MediaStream | null = null;
    let controlesZxing: { stop: () => void } | null = null;
    const lido = (codigo: string) => {
      if (parar || !codigo) return;
      parar = true;
      if ('vibrate' in navigator) navigator.vibrate(120);
      aoLerRef.current(codigo);
    };

    (async () => {
      if (!temCamera()) {
        setErro('Este aparelho/navegador não libera a câmera para o app. Digite o código ou use um leitor USB/Bluetooth (funciona como teclado).');
        return;
      }
      try {
        if (temNativo()) {
          setMotor('Leitor do navegador');
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          const v = video.current!;
          v.srcObject = stream;
          await v.play();
          const D = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
          const det = new D({ formats: ['code_128', 'qr_code', 'ean_13', 'code_39'] });
          const loop = async () => {
            if (parar) return;
            try {
              const r = await det.detect(v);
              if (r.length && r[0].rawValue) { lido(r[0].rawValue); return; }
            } catch { /* quadro ainda não pronto */ }
            setTimeout(loop, 180);
          };
          loop();
        } else {
          // iPhone/Safari e demais navegadores sem BarcodeDetector
          setMotor('Carregando leitor (ZXing)…');
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          if (parar) return;
          setMotor('Leitor ZXing (iPhone/Safari)');
          const leitor = new BrowserMultiFormatReader();
          controlesZxing = await leitor.decodeFromConstraints(
            { video: { facingMode: 'environment' } },
            video.current!,
            (resultado) => { if (resultado) lido(resultado.getText()); },
          );
          if (parar) controlesZxing.stop();
        }
      } catch {
        if (!parar) setErro('Não foi possível abrir a câmera. Permita o acesso à câmera no navegador e tente de novo — ou digite o código / use leitor USB/Bluetooth.');
      }
    })();
    return () => {
      parar = true;
      controlesZxing?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Modal titulo="📷 Ler etiqueta pela câmera" aoFechar={aoFechar}>
      {erro ? <div className="alert alert-warn">{erro}</div> : (
        <>
          <video ref={video} className="camera" playsInline muted />
          <p className="hint">Aponte para o código de barras da etiqueta. O app bipa sozinho ao reconhecer.{motor ? ` (${motor})` : ''}</p>
        </>
      )}
    </Modal>
  );
}
