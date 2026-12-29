export type FieldErrorMap = Record<string, string>;

export function cleanText(value: unknown, maxLen = 240): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function cleanMultilineText(value: unknown, maxLen = 2000): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

export function validateFullName(value: string): string | null {
  const clean = cleanText(value, 160);
  if (!clean) return 'Informe o nome completo.';
  if (clean.length < 4) return 'O nome deve ter pelo menos 4 caracteres.';
  if (!/\s+/.test(clean)) return 'Indique pelo menos nome e apelido.';
  return null;
}

export function validatePhone(value: string, required = true): string | null {
  const raw = cleanText(value, 40);
  if (!raw) return required ? 'Informe o número de telefone.' : null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) {
    return 'Informe um telefone válido (9 a 15 dígitos).';
  }
  return null;
}

export function validateEmail(value: string, required = false): string | null {
  const raw = cleanText(value, 180);
  if (!raw) return required ? 'Informe o endereço de e-mail.' : null;
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!re.test(raw)) return 'Informe um e-mail válido.';
  return null;
}

export function validateBiNumber(value: string, required = true): string | null {
  const raw = cleanText(value, 40).toUpperCase();
  if (!raw) return required ? 'Informe o número do Bilhete de Identidade.' : null;
  if (raw.length < 8) return 'O número de BI deve ter pelo menos 8 caracteres.';
  if (!/^[A-Z0-9-]+$/.test(raw)) {
    return 'O BI só pode conter letras, números e hífen.';
  }
  return null;
}

export function validateIsoDate(
  value: string,
  options?: { required?: boolean; label?: string; allowFuture?: boolean; minYear?: number }
): string | null {
  const raw = cleanText(value, 32);
  const label = options?.label || 'data';
  if (!raw) return options?.required ? `Informe a ${label}.` : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `Formato de ${label} inválido.`;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return `A ${label} indicada não existe no calendário.`;
  }
  const minYear = options?.minYear ?? 1920;
  if (y < minYear) return `O ano da ${label} deve ser igual ou posterior a ${minYear}.`;
  if (options?.allowFuture === false) {
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (dt.getTime() > todayUtc) {
      return `A ${label} não pode ser futura.`;
    }
  }
  return null;
}

export function parseSalaryValue(raw: string): number {
  const cleaned = String(raw ?? '')
    .replace(/kz|aoa|\s/gi, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function validateSalary(value: string, required = false): string | null {
  const raw = cleanText(value, 40);
  if (!raw) return required ? 'Informe o salário líquido mensal.' : null;
  const parsed = parseSalaryValue(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 'Informe um valor salarial válido em Kwanzas.';
  }
  if (parsed > 50_000_000) {
    return 'O valor salarial indicado excede o limite esperado.';
  }
  return null;
}

export function formatSalaryKzDisplay(value: string | number): string {
  const num = typeof value === 'number' ? value : parseSalaryValue(value);
  if (!Number.isFinite(num) || num <= 0) return String(value ?? '').trim();
  return `${new Intl.NumberFormat('pt-AO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)} Kz`;
}

export function validateBankAccount(value: string, required = false): string | null {
  const raw = cleanText(value, 60);
  if (!raw) return required ? 'Informe o número da conta bancária ou IBAN.' : null;
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  if (compact.length < 8) return 'Número de conta ou IBAN demasiado curto.';
  if (!/^[A-Z0-9.-]+$/.test(compact)) return 'Conta bancária com caracteres inválidos.';
  return null;
}

export function validateDeclarationField(
  field: string,
  value: string,
  serviceType: 'efectividade' | 'servico'
): string | null {
  switch (field) {
    case 'fullName':
      return validateFullName(value);
    case 'phone':
      return validatePhone(value, true);
    case 'email':
      return validateEmail(value, false);
    case 'birthDate':
      return validateIsoDate(value, { required: false, label: 'data de nascimento', allowFuture: false, minYear: 1930 });
    case 'biNumber':
      return validateBiNumber(value, true);
    case 'biIssueDate':
      return validateIsoDate(value, { required: false, label: 'data de emissão do BI', allowFuture: false, minYear: 1980 });
    case 'placementSchool':
      return cleanText(value, 180) ? null : 'Selecione ou indique a escola de colocação.';
    case 'bank':
      return serviceType === 'servico' && !cleanText(value, 120) ? 'Indique o banco.' : null;
    case 'bankAccount':
      return validateBankAccount(value, serviceType === 'servico');
    case 'netSalary':
      return validateSalary(value, serviceType === 'servico');
    case 'purpose':
      return cleanText(value, 220) ? null : 'Indique a finalidade do documento.';
    case 'issuePlace':
      return cleanText(value, 120) ? null : 'Indique o local de emissão.';
    case 'issueDate':
      return validateIsoDate(value, { required: true, label: 'data de emissão', allowFuture: true, minYear: 2020 });
    default:
      return null;
  }
}

export function validateDeclarationForm(
  data: Record<string, any>,
  serviceType: 'efectividade' | 'servico'
): FieldErrorMap {
  const fields = [
    'fullName',
    'phone',
    'email',
    'birthDate',
    'biNumber',
    'biIssueDate',
    'placementSchool',
    'bank',
    'bankAccount',
    'netSalary',
    'purpose',
    'issuePlace',
    'issueDate',
  ];
  const errors: FieldErrorMap = {};
  for (const field of fields) {
    const err = validateDeclarationField(field, String(data?.[field] ?? ''), serviceType);
    if (err) errors[field] = err;
  }
  return errors;
}
