import type { SupabaseClient } from '@supabase/supabase-js';
import type { Estado } from './domain';

/* Fotos de canhoto fora do JSON principal.
   Hoje a foto viaja como data URL dentro do documento da viagem (banco e
   localStorage ~5 MB): cada entrega engorda a sincronização inteira.
   Com o bucket "canhotos" do Supabase Storage (ver
   supabase/migracao-storage-canhotos.sql — PENDENTE de aprovação/aplicação),
   a foto sobe como arquivo e no JSON fica só o caminho (`fotoRef`).

   Fallback seguro enquanto a migração não é aplicada (ou sem sinal): a foto
   continua no JSON como data URL, exatamente como antes, e o envio é
   tentado de novo depois. Nada é apagado antes de o upload ser confirmado
   pelo servidor. A assinatura continua no JSON (é pequena e serve de prova
   mesmo offline). */

export const BUCKET_CANHOTOS = 'canhotos';

/** Teto da foto comprimida em caracteres do data URL (~195 KB de imagem).
    Com o Storage dá para guardar foto mais legível que os 480 px de antes,
    sem deixar o fallback no JSON estourar a memória do aparelho. */
export const LIMITE_FOTO_DATAURL = 260_000;

/** A partir daqui o app avisa que a memória local está enchendo, antes de
    o navegador recusar a gravação (localStorage costuma parar ~5 MB). */
export const AVISO_ARMAZENAMENTO = 3_500_000;

/** Caminho determinístico da foto no bucket: primeira pasta = empresa
    (é o que a policy do Storage confere), depois a carga e o canhoto.
    Reenviar a mesma foto sobrescreve o mesmo arquivo (upsert). */
export function caminhoFotoCanhoto(empresaId: string, cargaId: string, quando: number): string {
  const carga = cargaId.replace(/[^A-Za-z0-9-_]/g, '-');
  return `${empresaId}/${carga}/foto-${quando}.jpg`;
}

/** Tamanho aproximado, em bytes, da imagem de um data URL. */
export function bytesDataUrl(dataUrl: string): number {
  const virgula = dataUrl.indexOf(',');
  if (virgula < 0) return dataUrl.length;
  const dados = dataUrl.slice(virgula + 1);
  if (/;base64/i.test(dataUrl.slice(0, virgula))) {
    const padding = dados.endsWith('==') ? 2 : dados.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((dados.length * 3) / 4) - padding);
  }
  return dados.length;
}

export interface FotoPendente { cargaId: string; quando: number; foto: string }

/** Fotos ainda só no JSON (sem arquivo no Storage): aguardando envio. */
export function fotosPendentes(s: Estado): FotoPendente[] {
  const out: FotoPendente[] = [];
  for (const c of s.cargas) {
    const canhoto = c.canhoto;
    if (canhoto?.foto?.startsWith('data:') && !canhoto.fotoRef) {
      out.push({ cargaId: c.id, quando: canhoto.quando, foto: canhoto.foto });
    }
  }
  return out;
}

/** Marca a foto como enviada: guarda o caminho e tira o data URL do JSON.
    Só deve ser chamado depois da confirmação do upload. */
export function aplicarFotoEnviada(s: Estado, cargaId: string, fotoRef: string): Estado {
  let mudou = false;
  const cargas = s.cargas.map((c) => {
    if (c.id !== cargaId || !c.canhoto) return c;
    mudou = true;
    const { foto: _foto, ...canhoto } = c.canhoto;
    return { ...c, canhoto: { ...canhoto, fotoRef } };
  });
  return mudou ? { ...s, cargas } : s;
}

/** Tira do JSON as fotos que já têm arquivo no Storage (cópia redundante).
    Usado para liberar memória local numa emergência de quota. */
export function removerFotosJaEnviadas(s: Estado): Estado {
  let mudou = false;
  const cargas = s.cargas.map((c) => {
    if (!c.canhoto?.foto || !c.canhoto.fotoRef) return c;
    mudou = true;
    const { foto: _foto, ...canhoto } = c.canhoto;
    return { ...c, canhoto };
  });
  return mudou ? { ...s, cargas } : s;
}

export interface ResumoArmazenamento {
  /** tamanho aproximado do JSON da viagem (caracteres) */
  tamanhoJson: number;
  /** bytes somados das fotos ainda dentro do JSON */
  bytesFotos: number;
  qtdFotosNoJson: number;
  qtdPendentesEnvio: number;
}

export function resumoArmazenamento(s: Estado): ResumoArmazenamento {
  let bytesFotos = 0;
  let qtdFotosNoJson = 0;
  for (const c of s.cargas) {
    if (c.canhoto?.foto) { bytesFotos += bytesDataUrl(c.canhoto.foto); qtdFotosNoJson++; }
    if (c.canhoto?.assinatura) bytesFotos += bytesDataUrl(c.canhoto.assinatura);
  }
  return {
    tamanhoJson: JSON.stringify(s).length,
    bytesFotos,
    qtdFotosNoJson,
    qtdPendentesEnvio: fotosPendentes(s).length,
  };
}

export function dataUrlParaBlob(dataUrl: string): Blob {
  const virgula = dataUrl.indexOf(',');
  const cabecalho = virgula >= 0 ? dataUrl.slice(0, virgula) : '';
  const dados = virgula >= 0 ? dataUrl.slice(virgula + 1) : dataUrl;
  const tipo = /data:([^;]+)/i.exec(cabecalho)?.[1] ?? 'image/jpeg';
  if (/;base64/i.test(cabecalho)) {
    const binario = atob(dados);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new Blob([bytes], { type: tipo });
  }
  return new Blob([decodeURIComponent(dados)], { type: tipo });
}

export interface ResultadoEnvioFotos {
  enviadas: { cargaId: string; fotoRef: string }[];
  falhas: number;
  /** primeira mensagem de erro, para diagnóstico (ex.: bucket inexistente) */
  erro?: string;
}

/** Sobe as fotos pendentes para o Storage. Falha (sem sinal, bucket ainda
    não criado, sem permissão) não apaga nada: a foto segue no JSON e o
    chamador tenta de novo mais tarde. */
export async function enviarFotosPendentes(
  supabase: SupabaseClient, empresaId: string, s: Estado,
): Promise<ResultadoEnvioFotos> {
  const enviadas: { cargaId: string; fotoRef: string }[] = [];
  let falhas = 0;
  let erro: string | undefined;
  for (const p of fotosPendentes(s)) {
    const fotoRef = caminhoFotoCanhoto(empresaId, p.cargaId, p.quando);
    try {
      const { error } = await supabase.storage.from(BUCKET_CANHOTOS)
        .upload(fotoRef, dataUrlParaBlob(p.foto), { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      enviadas.push({ cargaId: p.cargaId, fotoRef });
    } catch (e) {
      falhas++;
      erro ??= e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
    }
  }
  return { enviadas, falhas, erro };
}

const cacheUrls = new Map<string, { url: string; expiraEm: number }>();

/** URL assinada (1 h) para ver a foto guardada no Storage. O bucket é
    privado: sem login da empresa, o link não abre. */
export async function urlFotoCanhoto(supabase: SupabaseClient | null, fotoRef: string): Promise<string | null> {
  if (!supabase) return null;
  const cache = cacheUrls.get(fotoRef);
  if (cache && cache.expiraEm > Date.now() + 60_000) return cache.url;
  try {
    const { data, error } = await supabase.storage.from(BUCKET_CANHOTOS).createSignedUrl(fotoRef, 3600);
    if (error || !data?.signedUrl) return null;
    cacheUrls.set(fotoRef, { url: data.signedUrl, expiraEm: Date.now() + 3600_000 });
    return data.signedUrl;
  } catch {
    return null;
  }
}

/** Comprime a foto da entrega mirando legibilidade com teto de tamanho:
    tenta 1024 px e vai reduzindo até caber em LIMITE_FOTO_DATAURL. */
export async function comprimirFoto(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = falha;
      i.src = url;
    });
    const tentativas: [number, number][] = [[1024, 0.72], [800, 0.66], [640, 0.6], [480, 0.55], [360, 0.5]];
    let resultado = '';
    for (const [largura, qualidade] of tentativas) {
      const escala = Math.min(1, largura / Math.max(img.width, 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * escala));
      c.height = Math.max(1, Math.round(img.height * escala));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      resultado = c.toDataURL('image/jpeg', qualidade);
      if (resultado.length <= LIMITE_FOTO_DATAURL) break;
    }
    return resultado;
  } finally {
    URL.revokeObjectURL(url);
  }
}
