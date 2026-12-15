import { describe, expect, it, vi } from 'vitest';
import { buscarCotaRio, lerCacheRio, parseCotaPortoManaus, parseRespostaRio, type LeituraRio } from './rio';

/* HTML sintético no formato descrito da página do Porto de Manaus (tabela
   diária data × cota). Não é cópia da página real. */
const HTML_TABELA = `<html><body><h1>Nível do Rio Negro</h1>
<table><tr><th>Data</th><th>Cota (m)</th></tr>
<tr><td>14/12/2026</td><td>19,35</td></tr>
<tr><td>13/12/2026</td><td>19,28</td></tr></table></body></html>`;

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

describe('Rio — parser da cota', () => {
  it('lê a cota mais recente da tabela diária', () => {
    expect(parseCotaPortoManaus(HTML_TABELA)).toEqual({ regua: 19.35, dataMedicao: '2026-12-14' });
  });

  it('aceita o formato solto "cota de 21,80 m"', () => {
    expect(parseCotaPortoManaus('<p>A cota de hoje é 21,80 m no porto.</p>')?.regua).toBe(21.8);
  });

  it('não inventa número quando a página não tem cota plausível', () => {
    expect(parseCotaPortoManaus('<p>Telefone (92) 3622-0000, ano 2026.</p>')).toBeNull();
    expect(parseCotaPortoManaus('<p>14/12/2026 — 99,99</p>')).toBeNull(); // fora da faixa plausível
  });

  it('proxy pode responder JSON {regua, data}', () => {
    expect(parseRespostaRio('{"regua": 18.42, "data": "2026-12-14"}')).toEqual({ regua: 18.42, dataMedicao: '2026-12-14' });
    expect(parseRespostaRio('{"regua": "muito"}')).toBeNull();
  });
});

describe('Rio — busca com cache e fallback', () => {
  it('busca, cita a fonte e grava cache; segunda chamada usa o cache', async () => {
    const storage = memoria();
    const fetchFn = vi.fn(async () => new Response(HTML_TABELA, { status: 200 }));
    const cfg = { fonte: 'porto-manaus' as const, urlProxy: '' };
    const l1 = await buscarCotaRio(cfg, { fetchFn: fetchFn as unknown as typeof fetch, storage, agora: 1_000_000 });
    expect(l1.regua).toBe(19.35);
    expect(l1.fonte).toMatch(/Porto de Manaus/);
    expect(l1.doCache).toBeUndefined();
    const l2 = await buscarCotaRio(cfg, { fetchFn: fetchFn as unknown as typeof fetch, storage, agora: 1_000_000 + 60_000 });
    expect(l2.doCache).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // cache vencido (mais de 6 h) não é usado
    expect(lerCacheRio(1_000_000 + 7 * 60 * 60 * 1000, storage)).toBeNull();
  });

  it('fonte manual não busca nada (régua do dia continua manual)', async () => {
    await expect(buscarCotaRio({ fonte: 'manual', urlProxy: '' })).rejects.toThrow(/manual/i);
  });

  it('falha de rede/CORS vira erro amigável, sem número inventado', async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(buscarCotaRio(
      { fonte: 'porto-manaus', urlProxy: '' },
      { fetchFn: fetchFn as unknown as typeof fetch, storage: memoria(), forcar: true },
    )).rejects.toThrow(/CORS|manualmente/);
  });

  it('proxy sem URL pede configuração', async () => {
    await expect(buscarCotaRio({ fonte: 'proxy', urlProxy: '  ' })).rejects.toThrow(/proxy/i);
  });

  it('leitura gravada no cache mantém fonte e data da medição', async () => {
    const storage = memoria();
    const leitura: LeituraRio = { regua: 20.1, dataMedicao: '2026-12-14', fonte: 'Porto de Manaus', urlFonte: 'x', obtidoEm: 5000 };
    const { gravarCacheRio } = await import('./rio');
    gravarCacheRio(leitura, storage);
    expect(lerCacheRio(6000, storage)).toMatchObject({ regua: 20.1, dataMedicao: '2026-12-14', doCache: true });
  });
});
