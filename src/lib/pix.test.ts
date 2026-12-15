import { describe, expect, it } from 'vitest';
import { crc16, normalizarChavePix, normalizarTextoPix, normalizarTxid, payloadPix, payloadPixValido, tipoChavePix, validarDadosPix } from './pix';

/* Chaves abaixo são FICTÍCIAS (exemplos do manual do BCB / inventadas para
   teste). Nenhuma chave real entra no repositório. */
const ALEATORIA_FICTICIA = '123e4567-e89b-12d3-a456-426655440000';

describe('Pix BR Code estático', () => {
  it('CRC16-CCITT confere com o vetor padrão ("123456789" → 29B1)', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('monta o payload no formato do exemplo do manual do BCB', () => {
    const p = payloadPix({ chave: ALEATORIA_FICTICIA, nome: 'Fulano de Tal', cidade: 'Brasilia', valor: 1 });
    expect(p).toBe(
      '00020126580014BR.GOV.BCB.PIX0136123e4567-e89b-12d3-a456-426655440000'
      + '52040000530398654041.005802BR5913FULANO DE TAL6008BRASILIA62070503***63047256',
    );
    expect(payloadPixValido(p)).toBe(true);
  });

  it('CRC16 confere e payload adulterado é rejeitado', () => {
    const p = payloadPix({ chave: 'empresa@exemplo.com.br', nome: 'Navegação Exemplo', cidade: 'Manaus', valor: 280, txid: 'PSABC123' });
    expect(p.endsWith(crc16(p.slice(0, -4)))).toBe(true);
    expect(payloadPixValido(p)).toBe(true);
    expect(payloadPixValido(p.replace('280.00', '999.00'))).toBe(false);
  });

  it('valor formatado com duas casas e txid limpo', () => {
    const p = payloadPix({ chave: 'empresa@exemplo.com.br', nome: 'Exemplo', cidade: 'Manaus', valor: 1234.5, txid: 'NG-7K2P 9Q!' });
    expect(p).toContain('54071234.50');
    expect(p).toContain('6212' + '0508NG7K2P9Q');
  });

  it('sem valor: pagador digita (campo 54 ausente)', () => {
    const p = payloadPix({ chave: 'empresa@exemplo.com.br', nome: 'Exemplo', cidade: 'Manaus' });
    expect(p).not.toContain('540');
    expect(payloadPixValido(p)).toBe(true);
  });

  it('nome e cidade sem acento, maiúsculas e truncados no limite EMV', () => {
    expect(normalizarTextoPix('Navegação São José do Rio Negro LTDA', 25)).toBe('NAVEGACAO SAO JOSE DO RIO');
    expect(normalizarTextoPix('Manaus', 15)).toBe('MANAUS');
    expect(normalizarTxid('')).toBe('***');
    expect(normalizarTxid('a'.repeat(40))).toHaveLength(25);
  });

  it('reconhece e normaliza os tipos de chave', () => {
    expect(tipoChavePix(ALEATORIA_FICTICIA)).toBe('aleatoria');
    expect(tipoChavePix('empresa@exemplo.com.br')).toBe('email');
    expect(tipoChavePix('+55 92 99999-0000')).toBe('telefone');
    expect(normalizarChavePix('+55 (92) 99999-0000')).toBe('+5592999990000');
    expect(tipoChavePix('000.000.000-00')).toBe('cpf'); // fictício, só formato
    expect(normalizarChavePix('00.000.000/0001-00')).toBe('00000000000100'); // fictício, só formato
    expect(tipoChavePix('minha-chave')).toBe('desconhecida');
  });

  it('validação barra cobrança sem chave/nome/cidade e valor inválido', () => {
    expect(validarDadosPix({ chave: '', nome: '', cidade: '' }).ok).toBe(false);
    expect(validarDadosPix({ chave: 'empresa@exemplo.com.br', nome: 'Exemplo', cidade: 'Manaus' }).ok).toBe(true);
    expect(() => payloadPix({ chave: '', nome: 'Exemplo', cidade: 'Manaus', valor: 10 })).toThrow(/chave/i);
    expect(() => payloadPix({ chave: 'empresa@exemplo.com.br', nome: 'Exemplo', cidade: 'Manaus', valor: 0 })).toThrow(/valor/i);
  });
});
