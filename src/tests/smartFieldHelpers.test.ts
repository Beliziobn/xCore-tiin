import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_SALARY_KZ,
  analyzeAngolaPhone,
  analyzeEmailInput,
  analyzeSalaryKz,
  autoStandardizeAngolaPhoneOnChange,
  getServicePurposeOptions,
  normalizeAngolaPhoneInput,
  normalizeSalaryKzInput,
  validateStrictEmail,
} from '../utils/smartFieldHelpers';
import { parseKz } from '../utils/declaracaoServicoStorage';
import { validateSalary } from '../utils/formValidation';

test('Email estrito rejeita textos inválidos e orienta passo a passo enquanto o utilizador digita', () => {
  const step1 = analyzeEmailInput('joao.silva', true);
  assert.equal(step1.isValid, false);
  assert.equal(step1.steps.hasLocal, true);
  assert.equal(step1.steps.hasAt, false);
  assert.match(step1.missingHint || '', /@/);

  const step2 = analyzeEmailInput('joao.silva@', true);
  assert.equal(step2.isValid, false);
  assert.equal(step2.steps.hasAt, true);
  assert.equal(step2.steps.hasValidTld, false);
  assert.ok(step2.domainSuggestions.includes('joao.silva@gmail.com'));

  const step3 = analyzeEmailInput('joao.silva@gmail', true);
  assert.equal(step3.isValid, false);
  assert.equal(step3.steps.hasValidTld, false);

  const spaces = analyzeEmailInput('joao silva@gmail.com', true);
  assert.equal(spaces.isValid, false);
  assert.equal(spaces.steps.noSpaces, false);

  const typo = analyzeEmailInput('maria@gmial.com', true);
  assert.equal(typo.isValid, true);
  assert.equal(typo.typoSuggestion, 'maria@gmail.com');

  assert.equal(validateStrictEmail('director@escola.gov.ao', true), null);
  assert.notEqual(validateStrictEmail('qualquercoisa', true), null);
  assert.notEqual(validateStrictEmail('a..b@gmail.com', true), null);
  assert.notEqual(validateStrictEmail('user@domain.c', true), null);
});

test('Telefone angolano padroniza automaticamente 9 dígitos ou 12 dígitos sem "+" para +244 XXX XXX XXX', () => {
  // 9 dígitos locais -> automatiza +244
  const local9 = analyzeAngolaPhone('923456789', true);
  assert.equal(local9.isValid, true);
  assert.equal(local9.formatted, '+244 923 456 789');
  assert.equal(local9.wasAutoPrefixed, true);
  assert.equal(normalizeAngolaPhoneInput('923456789'), '+244 923 456 789');

  // 12 dígitos com 244 mas sem "+" -> adiciona o "+" automaticamente
  const twelveNoPlus = analyzeAngolaPhone('244923456789', true);
  assert.equal(twelveNoPlus.isValid, true);
  assert.equal(twelveNoPlus.formatted, '+244 923 456 789');
  assert.equal(twelveNoPlus.wasPlusAdded, true);
  assert.equal(normalizeAngolaPhoneInput('244923456789'), '+244 923 456 789');

  // Já com +244 ou 00244 e telefone fixo (2XX)
  assert.equal(normalizeAngolaPhoneInput('+244923456789'), '+244 923 456 789');
  assert.equal(normalizeAngolaPhoneInput('00244931552114'), '+244 931 552 114');
  assert.equal(normalizeAngolaPhoneInput('222123456'), '+244 222 123 456');

  // Digitação em tempo real padroniza sem travar Backspace
  assert.equal(autoStandardizeAngolaPhoneOnChange('923456789', '92345678'), '+244 923 456 789');
  assert.equal(autoStandardizeAngolaPhoneOnChange('244923456789', '24492345678'), '+244 923 456 789');
  assert.equal(autoStandardizeAngolaPhoneOnChange('+244 923 456 78', '+244 923 456 789'), '+244 923 456 78');

  // Rejeita incompletos e prefixos fora de Angola
  const shortPhone = analyzeAngolaPhone('92345', true);
  assert.equal(shortPhone.isValid, false);
  assert.equal(shortPhone.remainingDigits, 4);

  const badPrefix = analyzeAngolaPhone('812345678', true);
  assert.equal(badPrefix.isValid, false);
});

test('Salário Líquido / Base impõe mínimo de 100.000 Kz, converte notação abreviada (176,00 -> 176.000,00) e gera extenso correcto', () => {
  assert.equal(MIN_SALARY_KZ, 100_000);

  // Casos explícitos do utilizador: 176,00 -> 176.000,00 Kz e 219,00 -> 219.000,00 Kz
  const s176 = analyzeSalaryKz('176,00', true);
  assert.equal(s176.isValid, true);
  assert.equal(s176.resolvedNumeric, 176_000);
  assert.equal(s176.formattedKz, '176.000,00');
  assert.equal(s176.wasAutoConvertedFromShort, true);
  assert.equal(s176.extensoLower, 'cento e setenta e seis mil kwanzas');
  assert.equal(normalizeSalaryKzInput('176,00'), '176.000,00');
  assert.equal(parseKz('176,00'), 176_000);

  const s219 = analyzeSalaryKz('219,00', true);
  assert.equal(s219.isValid, true);
  assert.equal(s219.resolvedNumeric, 219_000);
  assert.equal(s219.formattedKz, '219.000,00');
  assert.equal(s219.wasAutoConvertedFromShort, true);
  assert.equal(s219.extensoLower, 'duzentos e dezanove mil kwanzas');

  // Formato completo oficial 219.000,00
  const s219Full = analyzeSalaryKz('219.000,00', true);
  assert.equal(s219Full.isValid, true);
  assert.equal(s219Full.resolvedNumeric, 219_000);
  assert.equal(s219Full.wasAutoConvertedFromShort, false);
  assert.equal(s219Full.extensoLower, 'duzentos e dezanove mil kwanzas');

  // Salário mínimo exacto
  const sMin = analyzeSalaryKz('100.000,00', true);
  assert.equal(sMin.isValid, true);
  assert.equal(sMin.extensoLower, 'cem mil kwanzas');

  // Valores abaixo do salário mínimo (100.000 Kz) são sempre rejeitados
  assert.equal(analyzeSalaryKz('0', true).isValid, false);
  assert.equal(analyzeSalaryKz('50', true).isValid, false);
  assert.equal(analyzeSalaryKz('85.000,00', true).isValid, false);
  assert.equal(analyzeSalaryKz('99.999,00', true).isValid, false);
  assert.notEqual(validateSalary('85000', true), null);
  assert.equal(validateSalary('176,00', true), null);
});

test('Opções assertivas de Finalidade variam conforme o tipo de serviço SIGRE', () => {
  const servico = getServicePurposeOptions('DECLARACAO_SERVICO');
  const efectividade = getServicePurposeOptions('DECLARACAO_EFECTIVIDADE');
  const ferias = getServicePurposeOptions('GUIA_FERIAS');
  const transferencia = getServicePurposeOptions('GUIA_TRANSFERENCIA');

  assert.ok(servico.length >= 4);
  assert.ok(servico.some((o) => o.value.includes('conta bancária')));

  assert.ok(efectividade.length >= 4);
  assert.ok(efectividade.some((o) => o.value.includes('Concurso Público')));

  assert.ok(ferias.some((o) => o.value.toLowerCase().includes('férias') || o.value.toLowerCase().includes('licença')));
  assert.ok(transferencia.some((o) => o.value.toLowerCase().includes('transferência')));

  // Serviços distintos devolvem conjuntos distintos
  assert.notDeepEqual(servico, efectividade);
});
