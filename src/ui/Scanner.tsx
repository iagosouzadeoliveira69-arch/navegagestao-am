import { useEffect, useRef, useState } from 'react';
import { Modal } from './comum';

/* Leitura de etiqueta pela câmera do celular.
   Usa o leitor de códigos do próprio navegador (Chrome no Android).
   Onde não existe (iPhone/Safari), o app avisa e o código pode ser digitado
   ou lido por leitor USB/Bluetooth, que funciona como teclado. */

interface Detector { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector;

export const cameraDisponivel = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

export function Scanner({ aoLer, aoFechar }: { aoLer: (codigo: string) => void; aoFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState('');
  const aoLerRef = useRef(aoLer);
  aoLerRef.current = aoLer;

  useEffect(() => {
    let parar = false;
    let stream: MediaStream | null = null;
    (async () => {
      if (!cameraDisponivel()) {
        setErro('Este navegador não lê código pela câmera. Use o Chrome no Android, um leitor USB/Bluetooth ou digite o código.');
        return;
      }
      try {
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
            if (r.length && r[0].rawValue) {
              if ('vibrate' in navigator) navigator.vibrate(120);
              aoLerRef.current(r[0].rawValue);
              return;
            }
          } catch { /* quadro ainda não pronto */ }
          setTimeout(loop, 180);
        };
        loop();
      } catch {
        setErro('Não foi possível abrir a câmera. Permita o acesso à câmera no navegador e tente de novo.');
      }
    })();
    return () => {
      parar = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Modal titulo="📷 Ler etiqueta pela câmera" aoFechar={aoFechar}>
      {erro ? <div className="alert alert-warn">{erro}</div> : (
        <>
          <video ref={video} className="camera" playsInline muted />
          <p className="hint">Aponte para o código de barras da etiqueta. O app bipa sozinho ao reconhecer.</p>
        </>
      )}
    </Modal>
  );
}
