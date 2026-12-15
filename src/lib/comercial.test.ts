import { describe, expect, it } from 'vitest';
import { configPadrao, estadoVazio, migrar, pendenciasRecebimento, resumoRecebimentos } from './domain';

describe('Lote D — config e recebimentos', () => {
  it('config padrão nasce com Pix desligado e rio manual', () => {
    const c = configPadrao();
    expect(c.pix.chave).toBe('');
    expect(c.rio).toEqual({ fonte: 'manual', urlProxy: '' });
  });

  it('estado antigo (sem pix/rio) migra ganhando os padrões, sem perder o resto', () => {
    const antigo = estadoVazio() as unknown as Record<string, unknown>;
    const cfgAntiga = { ...(antigo.config as object) } as Record<string, unknown>;
    delete cfgAntiga.pix;
    delete cfgAntiga.rio;
    cfgAntiga.empresa = 'Navegação Antiga';
    const s = migrar({ ...antigo, config: cfgAntiga });
    expect(s.config.empresa).toBe('Navegação Antiga');
    expect(s.config.pix).toEqual({ chave: '', nome: '', cidade: 'Manaus' });
    expect(s.config.rio.fonte).toBe('manual');
  });

  it('resumo de recebimentos separa recebido (baixa manual) de a receber', () => {
    const s = estadoVazio();
    s.cargas = [
      { id: 'NG-1', nome: 'Arroz', destino: 'Coari', peso: 1000, m3: 1, tipo: 'fardo', zona: 'proa-bb', status: 'embarcado', atualizadoEm: 1 },
      { id: 'NG-2', nome: 'Óleo', destino: 'Coari', peso: 1000, m3: 1, tipo: 'caixa', zona: 'proa-be', status: 'entregue', atualizadoEm: 1, pagamento: { status: 'pago', forma: 'pix', quando: 2 } },
      { id: 'NG-3', nome: 'No porto', destino: 'Coari', peso: 1000, m3: 1, tipo: 'caixa', zona: null, status: 'porto', atualizadoEm: 1 },
    ];
    s.passagens = [
      { id: 'PS-1', nome: 'Maria', origem: 'Manaus', destino: 'Coari', tipo: 'rede', valor: 180, status: 'vendida', atualizadoEm: 1 },
      { id: 'PS-2', nome: 'João', origem: 'Manaus', destino: 'Coari', tipo: 'rede', valor: 180, status: 'cancelada', atualizadoEm: 1 },
    ];
    const itens = pendenciasRecebimento(s);
    // carga no porto e passagem cancelada não entram
    expect(itens.map((i) => i.id).sort()).toEqual(['NG-1', 'NG-2', 'PS-1']);
    const r = resumoRecebimentos(s);
    // frete Coari: maior entre 1000 kg × R$1,50 e 1 m³ × R$420 = R$1.500
    expect(r.recebido).toBe(1500);
    expect(r.aReceber).toBe(1500 + 180);
    expect(r.pendentes).toBe(2);
  });
});
