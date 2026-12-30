import { extensoKz, fmtKz } from './declaracaoServicoStorage';

/**
 * Motor central de validação assistida, padronização e sugestão inteligente do SIGRE:
 * 1. E-mail estrito com guia ao vivo durante a digitação e detecção de gralhas comuns.
 * 2. Telefone angolano (+244 + 9 dígitos) com padronização automática para 9 dígitos ou 12 dígitos sem "+".
 * 3. Opções assertivas de Finalidade por tipo de serviço SIGRE (mantendo escrita livre).
 * 4. Salário Líquido / Base (Kz) com salário mínimo obrigatório de 100.000,00 Kz,
 *    conversão inteligente de notação abreviada (ex.: 176,00 -> 176.000,00 Kz) e valor por extenso discreto.
 */

export const MIN_SALARY_KZ = 100_000;
export const MAX_SALARY_KZ = 50_000_000;

/* ============================================================================
 * 1. E-MAIL ESTRITO + ASSISTENTE EM TEMPO REAL
 * ============================================================================ */

const EMAIL_LOCAL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const EMAIL_DOMAIN_LABEL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const EMAIL_TLD_REGEX = /^[a-zA-Z]{2,24}$/;

const COMMON_EMAIL_DOMAINS = [
  'gmail.com',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'sigre.edu.ao',
  'gov.ao',
];

const EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.ao': 'gmail.com',
  'gmai.ao': 'gmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'hotamil.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'otlook.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'icoud.com': 'icloud.com',
  'iclod.com': 'icloud.com',
  'icloud.con': 'icloud.com',
};

export interface EmailAnalysis {
  raw: string;
  normalized: string;
  isEmpty: boolean;
  isValid: boolean;
  error: string | null;
  missingHint: string | null;
  typoSuggestion: string | null;
  domainSuggestions: string[];
  steps: {
    noSpaces: boolean;
    hasLocal: boolean;
    hasAt: boolean;
    hasDomain: boolean;
    hasValidTld: boolean;
  };
}

export function normalizeEmailInput(value: string): string {
  return String(value || '').trim().replace(/\s+/g, '').toLowerCase();
}

export function analyzeEmailInput(rawValue: string, required = false): EmailAnalysis {
  const raw = String(rawValue || '');
  const trimmed = raw.trim();
  const isEmpty = trimmed.length === 0;

  if (isEmpty) {
    return {
      raw,
      normalized: '',
      isEmpty: true,
      isValid: !required,
      error: required ? 'Indique um endereço de e-mail válido.' : null,
      missingHint: required ? 'Formato esperado: nome@dominio.com ou nome@escola.ao' : null,
      typoSuggestion: null,
      domainSuggestions: [],
      steps: {
        noSpaces: true,
        hasLocal: false,
        hasAt: false,
        hasDomain: false,
        hasValidTld: false,
      },
    };
  }

  const noSpaces = !/\s/.test(trimmed);
  const atMatches = trimmed.match(/@/g) || [];
  const hasSingleAt = atMatches.length === 1;
  const hasAt = atMatches.length >= 1;
  const atIdx = trimmed.indexOf('@');

  const localPart = hasAt ? trimmed.slice(0, atIdx) : trimmed;
  const domainPart = hasAt ? trimmed.slice(atIdx + 1).toLowerCase() : '';

  const hasValidLocalSyntax =
    localPart.length >= 1 &&
    localPart.length <= 64 &&
    EMAIL_LOCAL_REGEX.test(localPart) &&
    !localPart.startsWith('.') &&
    !localPart.endsWith('.') &&
    !localPart.includes('..');

  const domainLabels = domainPart ? domainPart.split('.') : [];
  const hasDomainName =
    domainLabels.length >= 1 &&
    domainLabels[0].length >= 1 &&
    EMAIL_DOMAIN_LABEL_REGEX.test(domainLabels[0]);

  const allDomainLabelsValid =
    domainLabels.length >= 2 &&
    domainPart.length <= 120 &&
    !domainPart.startsWith('.') &&
    !domainPart.endsWith('.') &&
    !domainPart.includes('..') &&
    domainLabels.slice(0, -1).every((lbl) => EMAIL_DOMAIN_LABEL_REGEX.test(lbl));

  const tld = domainLabels.length >= 2 ? domainLabels[domainLabels.length - 1] : '';
  const hasValidTld = allDomainLabelsValid && EMAIL_TLD_REGEX.test(tld);

  const typoFixedDomain = domainPart && EMAIL_DOMAIN_TYPOS[domainPart] ? EMAIL_DOMAIN_TYPOS[domainPart] : null;
  const typoSuggestion =
    hasValidLocalSyntax && typoFixedDomain ? `${localPart.toLowerCase()}@${typoFixedDomain}` : null;

  let domainSuggestions: string[] = [];
  if (noSpaces && hasValidLocalSyntax && hasSingleAt && !hasValidTld) {
    const partial = domainPart;
    const matches = COMMON_EMAIL_DOMAINS.filter((d) =>
      partial ? d.startsWith(partial) && d !== partial : true
    );
    domainSuggestions = matches.slice(0, 3).map((d) => `${localPart.toLowerCase()}@${d}`);
  }

  let error: string | null = null;
  let missingHint: string | null = null;

  if (!noSpaces) {
    error = 'O e-mail não pode conter espaços.';
    missingHint = 'Remova os espaços em branco';
  } else if (trimmed.length > 120) {
    error = 'O e-mail excede o limite de 120 caracteres.';
    missingHint = 'Reduza o comprimento do endereço';
  } else if (!hasAt) {
    error = 'Falta o símbolo "@" e o domínio (ex.: nome@gmail.com).';
    missingHint = 'Falta "@" e o domínio (ex.: @gmail.com)';
  } else if (!hasSingleAt) {
    error = 'O e-mail deve conter apenas um símbolo "@".';
    missingHint = 'Mantenha apenas um "@"';
  } else if (!hasValidLocalSyntax) {
    error = localPart.length === 0
      ? 'Escreva o nome do utilizador antes do "@".'
      : 'O nome antes do "@" contém caracteres inválidos ou pontos seguidos.';
    missingHint = localPart.length === 0 ? 'Falta o nome antes do "@"' : 'Corrija o nome antes do "@"';
  } else if (!domainPart) {
    error = 'Falta o domínio depois do "@" (ex.: gmail.com).';
    missingHint = 'Falta o domínio (ex.: gmail.com)';
  } else if (!domainPart.includes('.')) {
    error = 'Falta a extensão do domínio (ex.: .com ou .ao).';
    missingHint = 'Falta o ponto e a extensão (ex.: .com, .ao)';
  } else if (!allDomainLabelsValid) {
    error = 'O domínio do e-mail tem formato inválido (ex.: gmail.com).';
    missingHint = 'Corrija o domínio após o "@"';
  } else if (!hasValidTld) {
    error = 'A extensão após o ponto deve ter pelo menos 2 letras (ex.: .ao, .com).';
    missingHint = 'Complete a extensão (ex.: .com ou .ao)';
  }

  return {
    raw,
    normalized: trimmed.toLowerCase(),
    isEmpty: false,
    isValid: error === null,
    error,
    missingHint,
    typoSuggestion,
    domainSuggestions,
    steps: {
      noSpaces,
      hasLocal: hasValidLocalSyntax,
      hasAt: hasSingleAt,
      hasDomain: hasDomainName && domainPart.includes('.') && allDomainLabelsValid,
      hasValidTld,
    },
  };
}

export function validateStrictEmail(rawValue: string, required = false): string | null {
  const analysis = analyzeEmailInput(rawValue, required);
  return analysis.isValid ? null : analysis.error;
}

/* ============================================================================
 * 2. TELEFONE ANGOLANO (+244 + 9 DÍGITOS) — PADRONIZAÇÃO AUTOMÁTICA
 * ============================================================================ */

export interface AngolaPhoneAnalysis {
  raw: string;
  localDigits: string;
  formatted: string;
  isEmpty: boolean;
  isValid: boolean;
  wasAutoPrefixed: boolean;
  wasPlusAdded: boolean;
  detectedType: 'movel' | 'fixo' | 'desconhecido';
  remainingDigits: number;
  error: string | null;
  hint: string | null;
}

function extractAngolaPhoneRaw(value: string): {
  localDigits: string;
  hasExplicitPlus244: boolean;
  has244WithoutPlus: boolean;
  has00244: boolean;
  digitsOnly: string;
} {
  const trimmed = String(value || '').trim();
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (!digitsOnly) {
    return {
      localDigits: '',
      hasExplicitPlus244: trimmed.startsWith('+244'),
      has244WithoutPlus: false,
      has00244: false,
      digitsOnly: '',
    };
  }

  if (trimmed.startsWith('+244')) {
    return {
      localDigits: digitsOnly.slice(3),
      hasExplicitPlus244: true,
      has244WithoutPlus: false,
      has00244: false,
      digitsOnly,
    };
  }

  if (digitsOnly.startsWith('00244')) {
    return {
      localDigits: digitsOnly.slice(5),
      hasExplicitPlus244: false,
      has244WithoutPlus: true,
      has00244: true,
      digitsOnly,
    };
  }

  if (digitsOnly.startsWith('244') && digitsOnly.length >= 4) {
    return {
      localDigits: digitsOnly.slice(3),
      hasExplicitPlus244: false,
      has244WithoutPlus: true,
      has00244: false,
      digitsOnly,
    };
  }

  if (digitsOnly === '244') {
    return {
      localDigits: '',
      hasExplicitPlus244: false,
      has244WithoutPlus: true,
      has00244: false,
      digitsOnly,
    };
  }

  return {
    localDigits: digitsOnly,
    hasExplicitPlus244: false,
    has244WithoutPlus: false,
    has00244: false,
    digitsOnly,
  };
}

function groupNineDigits(d: string): string {
  const clean = d.slice(0, 9);
  if (clean.length <= 3) return clean;
  if (clean.length <= 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  return `${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6, 9)}`;
}

export function analyzeAngolaPhone(rawValue: string, required = false): AngolaPhoneAnalysis {
  const raw = String(rawValue || '');
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      raw,
      localDigits: '',
      formatted: '',
      isEmpty: true,
      isValid: !required,
      wasAutoPrefixed: false,
      wasPlusAdded: false,
      detectedType: 'desconhecido',
      remainingDigits: 9,
      error: required ? 'Indique o número de telefone (+244 e 9 dígitos).' : null,
      hint: required ? 'Padrão Angola: +244 9XX XXX XXX (ou apenas os 9 dígitos)' : null,
    };
  }

  const { localDigits, hasExplicitPlus244, has244WithoutPlus, digitsOnly } = extractAngolaPhoneRaw(trimmed);

  // Caso o utilizador escreva caracteres inválidos fora de dígitos, espaços, +, -, (, )
  const hasInvalidChars = /[^\d\s+\-().]/.test(trimmed);
  if (hasInvalidChars) {
    return {
      raw,
      localDigits,
      formatted: trimmed,
      isEmpty: false,
      isValid: false,
      wasAutoPrefixed: false,
      wasPlusAdded: false,
      detectedType: 'desconhecido',
      remainingDigits: Math.max(0, 9 - localDigits.length),
      error: 'Use apenas números e o prefixo +244.',
      hint: 'Remova letras ou símbolos inválidos',
    };
  }

  const firstLocal = localDigits[0] || '';
  const detectedType: 'movel' | 'fixo' | 'desconhecido' =
    firstLocal === '9' ? 'movel' : firstLocal === '2' ? 'fixo' : 'desconhecido';

  if (localDigits.length === 0) {
    return {
      raw,
      localDigits: '',
      formatted: '+244 ',
      isEmpty: false,
      isValid: false,
      wasAutoPrefixed: false,
      wasPlusAdded: has244WithoutPlus,
      detectedType: 'desconhecido',
      remainingDigits: 9,
      error: 'Faltam os 9 dígitos após o código +244.',
      hint: 'Código +244 detectado — faltam 9 dígitos (ex.: 923 456 789)',
    };
  }

  if (firstLocal !== '9' && firstLocal !== '2') {
    return {
      raw,
      localDigits,
      formatted: trimmed,
      isEmpty: false,
      isValid: false,
      wasAutoPrefixed: false,
      wasPlusAdded: has244WithoutPlus,
      detectedType: 'desconhecido',
      remainingDigits: Math.max(0, 9 - localDigits.length),
      error: 'Em Angola o número após +244 deve começar por 9 (móvel) ou 2 (fixo).',
      hint: 'Inicie com 9 (telemóvel) ou 2 (fixo), ex.: 923 456 789',
    };
  }

  if (localDigits.length < 9) {
    const missing = 9 - localDigits.length;
    const partialFormatted =
      hasExplicitPlus244 || has244WithoutPlus
        ? `+244 ${groupNineDigits(localDigits)}`
        : groupNineDigits(localDigits);
    return {
      raw,
      localDigits,
      formatted: partialFormatted,
      isEmpty: false,
      isValid: false,
      wasAutoPrefixed: false,
      wasPlusAdded: has244WithoutPlus,
      detectedType,
      remainingDigits: missing,
      error: `Número incompleto: faltam ${missing} ${missing === 1 ? 'dígito' : 'dígitos'} (${localDigits.length}/9).`,
      hint: `Faltam ${missing} ${missing === 1 ? 'dígito' : 'dígitos'} para completar +244 ${groupNineDigits(localDigits)}`,
    };
  }

  if (localDigits.length > 9) {
    const extra = localDigits.length - 9;
    return {
      raw,
      localDigits,
      formatted: `+244 ${groupNineDigits(localDigits.slice(0, 9))}`,
      isEmpty: false,
      isValid: false,
      wasAutoPrefixed: false,
      wasPlusAdded: has244WithoutPlus,
      detectedType,
      remainingDigits: 0,
      error: `Excesso de ${extra} ${extra === 1 ? 'dígito' : 'dígitos'}: após +244 o número tem exatamente 9 dígitos.`,
      hint: `Reduza para 9 dígitos após +244 (ex.: +244 ${groupNineDigits(localDigits.slice(0, 9))})`,
    };
  }

  // Exatamente 9 dígitos locais válidos!
  const standardized = `+244 ${groupNineDigits(localDigits)}`;
  const wasAutoPrefixed = !hasExplicitPlus244 && !has244WithoutPlus && digitsOnly.length === 9;
  const wasPlusAdded = has244WithoutPlus;

  return {
    raw,
    localDigits,
    formatted: standardized,
    isEmpty: false,
    isValid: true,
    wasAutoPrefixed,
    wasPlusAdded,
    detectedType,
    remainingDigits: 0,
    error: null,
    hint: wasPlusAdded
      ? `Padronizado automaticamente com "+": ${standardized}`
      : wasAutoPrefixed
        ? `Padronizado automaticamente com código de Angola: ${standardized}`
        : `Número angolano válido (${detectedType === 'movel' ? 'móvel' : 'fixo'})`,
  };
}

/**
 * Padroniza qualquer telefone angolano válido (9 dígitos ou 12 dígitos com/sem "+") para "+244 XXX XXX XXX".
 * Se ainda estiver incompleto, preserva o texto de forma limpa sem destruir a edição.
 */
export function normalizeAngolaPhoneInput(rawValue: string): string {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';
  const analysis = analyzeAngolaPhone(trimmed, false);
  if (analysis.isValid) {
    return analysis.formatted;
  }
  // Mesmo incompleto, se já colocou 244 + dígitos sem "+", ajuda a colocar "+"
  if (analysis.wasPlusAdded && analysis.localDigits.length > 0 && analysis.localDigits.length <= 9) {
    return `+244 ${groupNineDigits(analysis.localDigits)}`;
  }
  return trimmed;
}

/**
 * Helper seguro para usar em onChange:
 * - Nunca bloqueia o Backspace quando o utilizador está a apagar caracteres.
 * - Assim que o utilizador completa os 9 dígitos locais (ou 12 dígitos com 244 sem "+"),
 *   padroniza automaticamente para "+244 9XX XXX XXX".
 */
export function autoStandardizeAngolaPhoneOnChange(nextRaw: string, prevRaw: string): string {
  const next = String(nextRaw || '');
  const prev = String(prevRaw || '');
  if (next.length < prev.length) {
    return next;
  }
  const analysis = analyzeAngolaPhone(next, false);
  if (analysis.isValid) {
    return analysis.formatted;
  }
  // Se o utilizador digitou 244 + 4º dígito (9 ou 2) sem "+", adiciona logo "+244 "
  const digits = next.replace(/\D/g, '');
  if (!next.trim().startsWith('+') && digits.startsWith('244') && digits.length >= 4 && digits.length <= 12) {
    const rest = digits.slice(3);
    if (rest[0] === '9' || rest[0] === '2') {
      return `+244 ${groupNineDigits(rest)}`;
    }
  }
  return next;
}

/* ============================================================================
 * 3. SALÁRIO LÍQUIDO / BASE (KZ) — MÍNIMO 100.000 KZ + CONVERSÃO + EXTENSO
 * ============================================================================ */

export interface SalaryKzAnalysis {
  raw: string;
  isEmpty: boolean;
  rawNumeric: number;
  resolvedNumeric: number;
  formattedKz: string;
  extenso: string;
  extensoLower: string;
  wasAutoConvertedFromShort: boolean;
  isValid: boolean;
  error: string | null;
  conversionNote: string | null;
}

/**
 * Interpreta o valor numérico bruto digitado num campo de salário Kz,
 * distinguindo separador de milhares (.) de decimais (, ou . com 1-2 casas).
 */
export function parseRawSalaryNumber(rawValue: string | number): number {
  const cleaned = String(rawValue ?? '')
    .trim()
    .replace(/kz|kzs|aoa/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,]/g, '');

  if (!cleaned) return NaN;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Ex.: "219.000,00" (PT-AO) ou "219,000.00" (EN)
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return parseFloat(cleaned.replace(/,/g, ''));
  }

  if (hasComma) {
    // Ex.: "1,250,000" (múltiplas vírgulas como milhares)
    if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
      return parseFloat(cleaned.replace(/,/g, ''));
    }
    // Ex.: "176,00", "219,50", "234766,50"
    return parseFloat(cleaned.replace(',', '.'));
  }

  if (hasDot) {
    // Ex.: "219.000" ou "1.250.000" (ponto de milhares com 3 dígitos por grupo)
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      return parseFloat(cleaned.replace(/\./g, ''));
    }
    // Ex.: "176.00" ou "219.50"
    return parseFloat(cleaned);
  }

  return parseFloat(cleaned);
}

/**
 * Analisa o salário em Kwanzas aplicando a regra institucional do SIGRE:
 * - Salário mínimo obrigatório: 100.000,00 Kz.
 * - Valores abreviados entre 100 e 999,99 (ex.: "176,00", "219,00", "219,50", "176")
 *   são reconhecidos automaticamente como milhares ("176.000,00", "219.000,00", "219.500,00").
 * - Valores abaixo de 100.000,00 Kz (ex.: 0, 50, 85.000, 99.999) são rejeitados.
 */
export function analyzeSalaryKz(rawValue: string | number, required = false): SalaryKzAnalysis {
  const raw = String(rawValue ?? '');
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      raw,
      isEmpty: true,
      rawNumeric: NaN,
      resolvedNumeric: NaN,
      formattedKz: '',
      extenso: '',
      extensoLower: '',
      wasAutoConvertedFromShort: false,
      isValid: !required,
      error: required ? 'Indique o salário líquido mensal (mínimo 100.000,00 Kz).' : null,
      conversionNote: null,
    };
  }

  const rawNum = parseRawSalaryNumber(trimmed);
  if (!Number.isFinite(rawNum) || rawNum <= 0) {
    return {
      raw,
      isEmpty: false,
      rawNumeric: rawNum,
      resolvedNumeric: NaN,
      formattedKz: '',
      extenso: '',
      extensoLower: '',
      wasAutoConvertedFromShort: false,
      isValid: false,
      error: 'Informe um valor salarial válido em Kwanzas (mínimo 100.000,00 Kz).',
      conversionNote: null,
    };
  }

  let resolvedNum = rawNum;
  let wasAutoConvertedFromShort = false;

  // Regra institucional de conversão de notação abreviada:
  // Quem digita "176,00", "219,00", "176" ou "219,50" pretende indicar milhares de Kwanzas (176.000,00 / 219.500,00),
  // pois ninguém no sistema pode ter salário inferior ao mínimo de 100.000,00 Kz.
  if (rawNum >= 100 && rawNum < 1000) {
    resolvedNum = Math.round(rawNum * 1000 * 100) / 100;
    wasAutoConvertedFromShort = true;
  }

  const formattedKz = fmtKz(resolvedNum);
  const extenso = extensoKz(resolvedNum);
  const extensoLower = extenso ? extenso.charAt(0).toLowerCase() + extenso.slice(1) : '';

  if (resolvedNum < MIN_SALARY_KZ) {
    return {
      raw,
      isEmpty: false,
      rawNumeric: rawNum,
      resolvedNumeric: resolvedNum,
      formattedKz,
      extenso,
      extensoLower,
      wasAutoConvertedFromShort: false,
      isValid: false,
      error: `O salário não pode ser inferior ao salário mínimo de 100.000,00 Kz.`,
      conversionNote: null,
    };
  }

  if (resolvedNum > MAX_SALARY_KZ) {
    return {
      raw,
      isEmpty: false,
      rawNumeric: rawNum,
      resolvedNumeric: resolvedNum,
      formattedKz,
      extenso,
      extensoLower,
      wasAutoConvertedFromShort,
      isValid: false,
      error: 'Valor salarial acima do limite permitido (50.000.000,00 Kz). Confira os dígitos.',
      conversionNote: null,
    };
  }

  return {
    raw,
    isEmpty: false,
    rawNumeric: rawNum,
    resolvedNumeric: resolvedNum,
    formattedKz,
    extenso,
    extensoLower,
    wasAutoConvertedFromShort,
    isValid: true,
    error: null,
    conversionNote: wasAutoConvertedFromShort
      ? `Ajustado de ${trimmed} para ${formattedKz} Kz`
      : null,
  };
}

/**
 * Converte string salarial aplicando a regra do salário mínimo e notação abreviada.
 * Retorna o número resolvido (ou NaN se inválido).
 */
export function resolveSalaryKzNumber(rawValue: string | number): number {
  const analysis = analyzeSalaryKz(rawValue, false);
  return Number.isFinite(analysis.resolvedNumeric) ? analysis.resolvedNumeric : NaN;
}

/**
 * Normaliza o texto do campo de salário ao sair do campo (onBlur):
 * - "176,00" -> "176.000,00"
 * - "219,00" -> "219.000,00"
 * - "219000" -> "219.000,00"
 */
export function normalizeSalaryKzInput(rawValue: string): string {
  const analysis = analyzeSalaryKz(rawValue, false);
  if (analysis.isEmpty) return '';
  if (analysis.isValid && analysis.formattedKz) {
    return analysis.formattedKz;
  }
  return rawValue.trim();
}

/* ============================================================================
 * 4. OPÇÕES ASSERTIVAS DE FINALIDADE POR TIPO DE SERVIÇO SIGRE
 * ============================================================================ */

export interface ServicePurposeOption {
  label: string;
  value: string;
}

const PURPOSE_CATALOG: Record<string, ServicePurposeOption[]> = {
  DECLARACAO_SERVICO: [
    { label: 'Regularização de conta', value: 'à regularização da conta bancária' },
    { label: 'Abertura de conta', value: 'à abertura de conta bancária' },
    { label: 'Crédito bancário', value: 'ao pedido de crédito bancário' },
    { label: 'Actualização cadastral', value: 'à actualização de dados bancários e cadastrais' },
    { label: 'Comprovativo salarial', value: 'à comprovação de vínculo laboral e rendimento mensal' },
    { label: 'Pedido de visto', value: 'à instrução de processo de pedido de visto' },
  ],
  DECLARACAO_EFECTIVIDADE: [
    {
      label: 'Concurso público',
      value: 'Instrução do processo de candidatura ao Concurso Público de Acesso e de Ingresso Interno no Sector da Educação',
    },
    {
      label: 'Prova de efectividade / RH',
      value: 'Comprovação de efectividade e exercício activo de funções junto dos Recursos Humanos',
    },
    {
      label: 'Progressão na carreira',
      value: 'Instrução do processo de promoção e progressão na carreira docente',
    },
    {
      label: 'Bolsa / formação',
      value: 'Instrução do processo de candidatura a bolsa de estudo ou formação contínua',
    },
    {
      label: 'Efeitos bancários',
      value: 'Comprovação de vínculo funcional efectivo junto de instituição bancária',
    },
    {
      label: 'Transferência / mobilidade',
      value: 'Instrução do processo de transferência ou mobilidade institucional',
    },
  ],
  GUIA_FERIAS: [
    {
      label: 'Férias anuais',
      value: 'Gozo de licença disciplinar anual referente ao exercício laboral em curso',
    },
    {
      label: 'Férias acumuladas',
      value: 'Gozo de período de férias acumuladas devidamente autorizado pela Direcção',
    },
    {
      label: 'Licença especial',
      value: 'Gozo de licença especial autorizada nos termos da legislação vigente',
    },
  ],
  GUIA_COLOCACAO: [
    {
      label: 'Apresentação inicial',
      value: 'Apresentação e início de funções docentes na instituição escolar de destino',
    },
    {
      label: 'Reinício de funções',
      value: 'Reinício de funções após transferência ou mobilidade interna',
    },
    {
      label: 'Reafectação docente',
      value: 'Reafectação de docente para cobertura de necessidade lectiva',
    },
  ],
  FICHA_AVALIACAO: [
    {
      label: 'Avaliação anual',
      value: 'Avaliação anual de desempenho docente referente ao ano lectivo em curso',
    },
    {
      label: 'Progressão de categoria',
      value: 'Instrução do processo de progressão e mudança de categoria docente',
    },
  ],
  DECLARACAO_MATRICULA: [
    {
      label: 'Abono de família',
      value: 'Comprovação de matrícula e frequência escolar para efeitos de abono de família',
    },
    {
      label: 'Bolsa de estudo',
      value: 'Instrução do processo de candidatura a bolsa de estudo',
    },
    {
      label: 'Transferência escolar',
      value: 'Comprovação de vínculo escolar para efeitos de transferência',
    },
    {
      label: 'Fins administrativos',
      value: 'Comprovação de matrícula e frequência escolar para fins administrativos',
    },
  ],
  BOLETIM_NOTAS: [
    {
      label: 'Acompanhamento escolar',
      value: 'Acompanhamento do aproveitamento escolar pelo encarregado de educação',
    },
    {
      label: 'Matrícula / candidatura',
      value: 'Instrução de processo de matrícula ou candidatura escolar',
    },
    {
      label: 'Bolsa de mérito',
      value: 'Comprovação de aproveitamento escolar para candidatura a bolsa de mérito',
    },
  ],
  GUIA_TRANSFERENCIA: [
    {
      label: 'Mudança de residência',
      value: 'Transferência escolar por motivo de mudança de residência do agregado familiar',
    },
    {
      label: 'Proximidade escolar',
      value: 'Transferência para instituição de ensino mais próxima da residência do aluno',
    },
    {
      label: 'Prosseguimento de estudos',
      value: 'Transferência escolar para prosseguimento de estudos no nível seguinte',
    },
  ],
  GERAL: [
    { label: 'Regularização bancária', value: 'Regularização ou actualização de conta bancária' },
    { label: 'Concurso público', value: 'Instrução de candidatura a concurso público no Sector da Educação' },
    { label: 'Progressão de carreira', value: 'Instrução do processo de progressão na carreira' },
    { label: 'Efeitos administrativos', value: 'Instrução de processo administrativo oficial' },
  ],
};

export function normalizePurposeServiceKey(serviceType?: string | null): string {
  const raw = String(serviceType || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!raw) return 'GERAL';
  if (raw.includes('SERVICO') || raw === 'DECLARACAO_SERVICO') return 'DECLARACAO_SERVICO';
  if (raw.includes('EFECTIVIDADE') || raw === 'DECLARACAO_EFECTIVIDADE') return 'DECLARACAO_EFECTIVIDADE';
  if (raw.includes('FERIAS') || raw === 'GUIA_FERIAS') return 'GUIA_FERIAS';
  if (raw.includes('COLOCACAO') || raw === 'GUIA_COLOCACAO') return 'GUIA_COLOCACAO';
  if (raw.includes('AVALIACAO') || raw === 'FICHA_AVALIACAO') return 'FICHA_AVALIACAO';
  if (raw.includes('MATRICULA') || raw === 'DECLARACAO_MATRICULA') return 'DECLARACAO_MATRICULA';
  if (raw.includes('BOLETIM') || raw.includes('NOTAS') || raw.includes('CERTIFICADO')) return 'BOLETIM_NOTAS';
  if (raw.includes('TRANSFERENCIA') || raw === 'GUIA_TRANSFERENCIA') return 'GUIA_TRANSFERENCIA';
  return 'GERAL';
}

export function getServicePurposeOptions(serviceType?: string | null): ServicePurposeOption[] {
  const key = normalizePurposeServiceKey(serviceType);
  return PURPOSE_CATALOG[key] || PURPOSE_CATALOG.GERAL;
}
