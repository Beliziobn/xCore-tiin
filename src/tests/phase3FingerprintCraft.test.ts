import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateSigreAuthenticityCode } from '../components/common/InstitutionalSealCard';
import { recordPautaFinalAuditHistory } from '../services/miniPautaWorkflowService';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Phase 3 Gate — Fingerprint Moment, Ilusão do Trabalho & Artesanato Institucional', () => {
  it('generateSigreAuthenticityCode produces deterministic verifiable SIGRE-YYYY-ENTITY-HEX4 codes', () => {
    const codeA = generateSigreAuthenticityCode({
      classe: '8ª Classe',
      turma: 'Turma B',
      disciplina: 'Matemática',
      periodo: 'IT',
      schoolName: 'Escola Primária e Secundária Nº 12',
      timestampIso: '2027-04-15T10:30:00.000Z',
    });
    const codeB = generateSigreAuthenticityCode({
      classe: '8ª Classe',
      turma: 'Turma B',
      disciplina: 'Matemática',
      periodo: 'IT',
      schoolName: 'Escola Primária e Secundária Nº 12',
      timestampIso: '2027-04-15T10:30:00.000Z',
    });
    assert.equal(codeA, codeB);
    assert.match(codeA, /^SIGRE-2027-8B-[0-9A-F]{4}$/);

    const codeOther = generateSigreAuthenticityCode({
      classe: '9ª Classe',
      turma: 'Turma A',
      periodo: 'FINAL',
      schoolName: 'Escola Primária e Secundária Nº 12',
      timestampIso: '2027-04-15T10:30:00.000Z',
    });
    assert.match(codeOther, /^SIGRE-2027-9A-[0-9A-F]{4}$/);
    assert.notEqual(codeA, codeOther);
  });

  it('InstitutionalSealCard uses SigrePrimitives, SigreIcon, --sigre-* tokens and zero lucide-react', () => {
    const src = readSrc('src/components/common/InstitutionalSealCard.tsx');
    assert.doesNotMatch(src, /from\s+['"]lucide-react['"]/);
    assert.match(src, /SigreIcon/);
    assert.match(src, /ActionProgressButton/);
    assert.match(src, /ModalShell/);
    assert.match(src, /sigre-seal-stamp/);
    assert.match(src, /var\(--sigre-border\)/);
    assert.match(src, /Código de Autenticidade SIGRE/);
    assert.match(src, /primaryAction/);
    assert.match(src, /secondaryAction/);
  });

  it('TeacherClassPage wraps mini-pauta submission with pre-submit diagnostics ModalShell and InstitutionalSealModal', () => {
    const src = readSrc('src/components/pages/TeacherClassPage.tsx');
    assert.match(src, /teacher-minipauta-presubmit-modal/);
    assert.match(src, /Conferência Pré-Envio da Mini-Pauta/);
    assert.match(src, /teacher-minipauta-sealed-modal/);
    assert.match(src, /InstitutionalSealModal/);
    assert.match(src, /generateSigreAuthenticityCode/);
    assert.match(src, /transitionMiniPautaWorkflow/);
    assert.match(src, /Selada e Enviada à Direcção/);
  });

  it('DirectorPautasPage separates Homologar (ModalShell + InstitutionalSealModal) from Reabrir (ConfirmDestructiveAction with mandatory reason)', () => {
    const src = readSrc('src/components/pages/director/DirectorPautasPage.tsx');
    // No 1-click binary toggle left anywhere
    assert.doesNotMatch(src, /const nextStatus = isCurrentTurmaHomologated \? 'pendente' : 'homologada'/);
    // Homologation review + seal modal with clear CTAs
    assert.match(src, /director-pauta-homologation-review-modal/);
    assert.match(src, /Revisão de Homologação Oficial/);
    assert.match(src, /director-pauta-homologated-seal-modal/);
    assert.match(src, /Descarregar Pauta A4 Oficial/);
    assert.match(src, /Voltar às Turmas/);
    // Reopen protection with mandatory reason + audit history
    assert.match(src, /<ConfirmDestructiveAction[\s\S]*requireReason/);
    assert.match(src, /recordPautaFinalAuditHistory/);
  });

  it('recordPautaFinalAuditHistory writes auditable homologar and reabrir entries into wf.historico', async () => {
    const fakeStore = new Map<string, string>();
    const prevLS = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (fakeStore.has(k) ? fakeStore.get(k)! : null),
      setItem: (k: string, v: string) => {
        fakeStore.set(k, String(v));
      },
      removeItem: (k: string) => {
        fakeStore.delete(k);
      },
    };

    try {
      const directorUser: any = {
        id: 'dir-01',
        firstName: 'Ana',
        lastName: 'Mendes',
        role: 'diretor',
        schoolRole: 'diretor_geral',
        cargoTitle: 'Directora Geral',
        schoolId: 'esc-1',
        schoolName: 'Escola Nº 12',
      };

      const wfHomolog = await recordPautaFinalAuditHistory({
        pautaFinalId: 'pauta-test-8b',
        schoolId: 'esc-1',
        schoolName: 'Escola Nº 12',
        classe: '8ª Classe',
        turma: 'Turma B',
        periodo: 'FINAL',
        action: 'homologar',
        user: directorUser,
        authenticityCode: 'SIGRE-2027-8B-9F3A',
      });

      assert.equal(wfHomolog.estado, 'aprovada');
      assert.equal(wfHomolog.historico.length, 1);
      assert.equal(wfHomolog.historico[0].accao, 'aprovada');
      assert.equal(wfHomolog.historico[0].autorNome, 'Ana Mendes');
      assert.match(wfHomolog.historico[0].motivo || '', /SIGRE-2027-8B-9F3A/);

      const wfReopen = await recordPautaFinalAuditHistory({
        pautaFinalId: 'pauta-test-8b',
        schoolId: 'esc-1',
        schoolName: 'Escola Nº 12',
        classe: '8ª Classe',
        turma: 'Turma B',
        periodo: 'FINAL',
        action: 'reabrir',
        user: directorUser,
        motivo: 'Correcção de nota de exame de recurso',
      });

      assert.equal(wfReopen.estado, 'devolvida');
      assert.equal(wfReopen.historico.length, 2);
      assert.equal(wfReopen.historico[0].accao, 'reaberta');
      assert.equal(wfReopen.historico[0].motivo, 'Correcção de nota de exame de recurso');
      assert.equal(wfReopen.historico[0].autorNome, 'Ana Mendes');
      assert.ok(wfReopen.historico[0].timestamp);
    } finally {
      (globalThis as any).localStorage = prevLS;
    }
  });

  it('Narrated Ilusão do Trabalho via actionProgress.ts is wired into PDF exports and BackupManagerModal, and SchoolAnnouncementsPage uses A4 skeleton', () => {
    const directorPautas = readSrc('src/components/pages/director/DirectorPautasPage.tsx');
    assert.match(directorPautas, /startActionProgress/);
    assert.match(directorPautas, /A auditar notas, faltas e critérios de transição da/);
    assert.match(directorPautas, /A calcular médias finais e situações pedagógicas de/);
    assert.match(directorPautas, /A diagramar folha oficial A4 com insígnia e assinatura da Direcção/);
    assert.match(directorPautas, /Pauta Oficial A4 concluída e pronta\./);

    const pautaModal = readSrc('src/components/modals/PautaPdfExportModal.tsx');
    assert.match(pautaModal, /runWithActionProgress|startActionProgress/);
    assert.match(pautaModal, /Pauta Oficial A4 concluída e pronta\./);

    const backupModal = readSrc('src/components/modals/BackupManagerModal.tsx');
    assert.match(backupModal, /startActionProgress/);
    assert.match(backupModal, /finishActionProgress/);

    const announcementsPage = readSrc('src/components/pages/SchoolAnnouncementsPage.tsx');
    assert.doesNotMatch(announcementsPage, /lucide-react/);
    assert.doesNotMatch(announcementsPage, /Loader2/);
    assert.match(announcementsPage, /animate-pulse/);
    assert.match(announcementsPage, /Folha Oficial A4/);
  });

  it('Zero direct lucide-react imports remain in the 6 targeted critical files', () => {
    const targetFiles = [
      'src/components/common/GlobalErrorBoundary.tsx',
      'src/components/pages/PendingApprovalPage.tsx',
      'src/components/common/AccessDeniedGuard.tsx',
      'src/components/common/ActionProgressDock.tsx',
      'src/components/pages/director/DirectorRoomsPage.tsx',
      'src/components/modals/BackupManagerModal.tsx',
    ];

    for (const rel of targetFiles) {
      const content = readSrc(rel);
      assert.doesNotMatch(
        content,
        /from\s+['"]lucide-react['"]/,
        `Found forbidden lucide-react import in ${rel}`
      );
      assert.match(content, /SigreIcon/, `Expected SigreIcon usage in ${rel}`);
    }
  });
});
