/* Pix estático (BR Code) sem provedor de pagamento.
   Gera o payload EMV do Manual de Padrões para Iniciação do Pix (BCB) com a
   chave do dono configurada em Configurações: o cliente paga direto na conta
   do dono, pelo QR Code ou pelo copia-e-cola, e a baixa é MANUAL (o app não
   tem como saber que o dinheiro caiu — isso exige um PSP com webhook, ver
   docs/LOTE-D-PRODUTO-COMERCIAL.md). Nenhuma chave real mora no código. */

export interface DadosPix {
  chave: string; // CPF/CNPJ, e-mail, telefone (+55...) ou chave aleatória
  nome: string; // recebedor (máx. 25 caracteres no payload)
  cidade: string; // cidade do recebedor (máx. 15 caracteres no payload)
  valor?: number | null; // R$; null/ausente = pagador digita o valor
  txid?: string; // identificador da cobrança (máx. 25, só letras e números)
  descricao?: string; // texto opcional exibido no app do pagador
}

/** CRC16-CCITT (polinômio 0x1021, inicial 0xFFFF) — o checksum do BR Code. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Campo EMV: ID (2) + tamanho (2) + valor. */
const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

/** Nome/cidade no payload: maiúsculas, sem acento, só caracteres seguros. */
export function normalizarTextoPix(texto: string, max: number): string {
  return texto
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
    .slice(0, max).trim();
}

/** txid válido: até 25 caracteres alfanuméricos. Sem txid usa "***" (padrão BCB). */
export function normalizarTxid(txid?: string): string {
  const limpo = (txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
  return limpo || '***';
}

export type TipoChavePix = 'cpf' | 'cnpj' | 'email' | 'telefone' | 'aleatoria' | 'desconhecida';

export function tipoChavePix(chave: string): TipoChavePix {
  const c = chave.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return 'aleatoria';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return 'email';
  if (/^\+\d{12,13}$/.test(c.replace(/[\s()-]/g, ''))) return 'telefone';
  const digitos = c.replace(/\D/g, '');
  if (digitos.length === 11 && /^[\d.\-\s]+$/.test(c)) return 'cpf';
  if (digitos.length === 14 && /^[\d.\-/\\\s]+$/.test(c)) return 'cnpj';
  return 'desconhecida';
}

/** Chave como vai no payload: CPF/CNPJ só dígitos, telefone com +55, resto como digitado. */
export function normalizarChavePix(chave: string): string {
  const c = chave.trim();
  const tipo = tipoChavePix(c);
  if (tipo === 'cpf' || tipo === 'cnpj') return c.replace(/\D/g, '');
  if (tipo === 'telefone') return c.replace(/[\s()-]/g, '');
  return c;
}

export interface ValidacaoPix { ok: boolean; erros: string[]; tipo: TipoChavePix }

/** Validação de formulário (Configurações): pega erro de digitação antes de cobrar. */
export function validarDadosPix(d: Pick<DadosPix, 'chave' | 'nome' | 'cidade'>): ValidacaoPix {
  const erros: string[] = [];
  const tipo = tipoChavePix(d.chave ?? '');
  if (!d.chave?.trim()) erros.push('Informe a chave Pix.');
  else if (tipo === 'desconhecida') erros.push('Chave não reconhecida: use CPF, CNPJ, e-mail, telefone (+55DDDnumero) ou chave aleatória.');
  if (!normalizarTextoPix(d.nome ?? '', 25)) erros.push('Informe o nome do recebedor (como está na conta).');
  if (!normalizarTextoPix(d.cidade ?? '', 15)) erros.push('Informe a cidade do recebedor.');
  return { ok: erros.length === 0, erros, tipo };
}

/**
 * Monta o payload BR Code estático (copia-e-cola). Lança Error com mensagem
 * amigável se os dados estiverem incompletos — a tela mostra o erro em vez de
 * gerar um QR que o banco do cliente recusaria.
 */
export function payloadPix(d: DadosPix): string {
  const v = validarDadosPix(d);
  if (!v.ok) throw new Error(v.erros.join(' '));
  if (d.valor != null && !(d.valor > 0)) throw new Error('Valor da cobrança deve ser maior que zero.');

  const conta = campo('00', 'BR.GOV.BCB.PIX') // GUI como no exemplo do manual do BCB
    + campo('01', normalizarChavePix(d.chave))
    + (d.descricao?.trim() ? campo('02', normalizarTextoPix(d.descricao, 40)) : '');

  let payload = campo('00', '01') // Payload Format Indicator
    + campo('26', conta) // Merchant Account Information (Pix)
    + campo('52', '0000') // Merchant Category Code
    + campo('53', '986'); // moeda: BRL
  if (d.valor != null) payload += campo('54', d.valor.toFixed(2));
  payload += campo('58', 'BR')
    + campo('59', normalizarTextoPix(d.nome, 25))
    + campo('60', normalizarTextoPix(d.cidade, 15))
    + campo('62', campo('05', normalizarTxid(d.txid)));
  payload += '6304';
  return payload + crc16(payload);
}

/** Confere um payload: estrutura mínima + CRC. Usado nos testes e para
    validar payload colado de fora antes de exibir. */
export function payloadPixValido(payload: string): boolean {
  if (!payload.startsWith('000201') || payload.length < 30) return false;
  const crcInformado = payload.slice(-4).toUpperCase();
  return crc16(payload.slice(0, -4)) === crcInformado;
}
