import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActionProgressButton, SoftTableShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { InstitutionalSealCard } from '../common/InstitutionalSealCard';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';
import type { UserAccount } from '../../types';
import { AuditLogger } from '../../services/auditLogger';
import {
  resolveSchoolDirectorSignature,
  resolveSchoolSecretarySignature,
  SIGNATURE_UPDATED_EVENT,
} from '../../utils/signatureRegistry';
import { AngolanDocumentPreview } from './AngolanDocumentPreview';
import {
  buildAngolanDocumentContent,
  DOC_TYPE_META,
  exportAngolanOfficialDocumentPdf,
  formatAngolanNumericDate,
  type ArchiveCategory,
  type ArchiveEntry,
  type IssuedDocType,
  type ProtocolEntry,
  type ProtocolStatus,
  type SecretariatDocRecord,
  type SecretariatGovernance,
  type SecretariatGrades,
  type SecretariatStudentInput,
  type StudentChecklistSnapshot,
} from './angolanSchoolDocuments';

type SecretariatView = 'emissao' | 'protocolo' | 'dossie_unico' | 'arquivo' | 'seguranca';

export interface SchoolSecretariatHubProps {
  currentUser?: UserAccount | null;
  schoolName: string;
  municipality?: string;
  province?: string;
  students: SecretariatStudentInput[];
  gradesMap?: Record<string, SecretariatGrades>;
  directorName?: string;
  directorSignatureUrl?: string;
  directorAutoApplySignature?: boolean;
  secretaryName?: string;
  secretarySignatureUrl?: string;
  secretaryAutoApplySignature?: boolean;
  onUpdateStudentStatus?: (student: SecretariatStudentInput, nextStatus: string) => void;
}

const DOC_TYPE_ORDER: IssuedDocType[] = [
  'declaracao_matricula',
  'boletim_notas',
  'certificado_habilitacoes',
  'guia_transferencia',
  'historico_escolar',
  'convocatoria_encarregado',
];

const ARCHIVE_CATEGORIES: ArchiveCategory[] = [
  'Vida do Aluno',
  'Pautas e Atas',
  'Documentos da Escola',
  'Professores e Equipa',
];

const PROTOCOL_STATUS_LABELS: Record<ProtocolStatus, string> = {
  recebido: 'Recebido',
  em_conferencia: 'Em Conferência',
  pronto: 'Pronto',
  entregue: 'Entregue',
};

const PROTOCOL_NEXT_STATUS: Record<ProtocolStatus, ProtocolStatus | null> = {
  recebido: 'em_conferencia',
  em_conferencia: 'pronto',
  pronto: 'entregue',
  entregue: null,
};

function makeSchoolSlug(schoolName: string): string {
  const clean = String(schoolName || 'escola')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'escola';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota safe: falha silenciosa sem travar UI
  }
}

function nextCode(prefix: string, existingCount: number): string {
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(existingCount + 1).padStart(3, '0')}`;
}

export const SchoolSecretariatHub: React.FC<SchoolSecretariatHubProps> = ({
  currentUser,
  schoolName,
  municipality = 'Quêssua',
  province = 'Malanje',
  students,
  gradesMap = {},
  directorName,
  directorSignatureUrl,
  directorAutoApplySignature = true,
  secretaryName,
  secretarySignatureUrl,
  secretaryAutoApplySignature = true,
  onUpdateStudentStatus,
}) => {
  const slug = useMemo(() => makeSchoolSlug(schoolName), [schoolName]);
  const storageKeys = useMemo(
    () => ({
      docs: `sigre_director_secdocs_v2_${slug}`,
      protocol: `sigre_director_secprot_v2_${slug}`,
      archive: `sigre_director_secarch_v2_${slug}`,
      checklists: `sigre_director_seccheck_v2_${slug}`,
      governance: `sigre_director_secgov_v2_${slug}`,
    }),
    [slug]
  );

  const actorFullName = useMemo(() => {
    const raw = `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim();
    return raw || currentUser?.email || 'Secretaria Escolar';
  }, [currentUser]);

  const defaultGovernance: SecretariatGovernance = useMemo(
    () => ({
      academicYear: '2026',
      lockT1: false,
      lockT2: false,
      lockT3: false,
      requireBiForTransfer: false,
      autoArchiveTransfers: true,
      defaultSecretaryTitle: 'O(A) Secretário(a) Escolar',
      defaultDirectorTitle: 'O(A) Director(a) da Escola',
      secretaryName: secretaryName || actorFullName,
      directorName: directorName || 'Direcção da Escola',
    }),
    [actorFullName, directorName, secretaryName]
  );

  const [view, setView] = useState<SecretariatView>('emissao');
  const [issuedDocs, setIssuedDocs] = useState<SecretariatDocRecord[]>(() =>
    readJson<SecretariatDocRecord[]>(storageKeys.docs, [])
  );
  const [protocols, setProtocols] = useState<ProtocolEntry[]>(() =>
    readJson<ProtocolEntry[]>(storageKeys.protocol, [])
  );
  const [archives, setArchives] = useState<ArchiveEntry[]>(() =>
    readJson<ArchiveEntry[]>(storageKeys.archive, [])
  );
  const [checklists, setChecklists] = useState<Record<string, StudentChecklistSnapshot>>(() =>
    readJson<Record<string, StudentChecklistSnapshot>>(storageKeys.checklists, {})
  );
  const [governance, setGovernance] = useState<SecretariatGovernance>(() => ({
    ...defaultGovernance,
    ...readJson<Partial<SecretariatGovernance>>(storageKeys.governance, {}),
  }));

  // Estado de emissão
  const [selectedDocType, setSelectedDocType] = useState<IssuedDocType>('declaracao_matricula');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [shiftOverride, setShiftOverride] = useState<'Manhã' | 'Tarde' | 'Noite'>('Manhã');
  const [purpose, setPurpose] = useState<string>(
    DOC_TYPE_META.declaracao_matricula.defaultPurpose
  );
  const [destinationSchool, setDestinationSchool] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => formatAngolanNumericDate());
  const [meetingTime, setMeetingTime] = useState('09:00');
  const [meetingLocation, setMeetingLocation] = useState(`Gabinete da Direcção — ${schoolName}`);
  const [meetingSubject, setMeetingSubject] = useState(
    'Acompanhamento pedagógico do educando'
  );
  const { notifySuccess, notifyError } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);
  const [lastIssuedSeal, setLastIssuedSeal] = useState<{
    code: string;
    protocolCode: string;
    docLabel: string;
    studentName: string;
    gradeClass: string;
    turma: string;
    timestampIso: string;
  } | null>(null);

  // Protocolo filtros & modal
  const [protocolFilter, setProtocolFilter] = useState<'pendentes' | 'entregues' | 'todos'>(
    'pendentes'
  );
  const [protocolSearch, setProtocolSearch] = useState('');
  const [showNewProtocolModal, setShowNewProtocolModal] = useState(false);
  const [newProtName, setNewProtName] = useState('');
  const [newProtStudent, setNewProtStudent] = useState('');
  const [newProtPhone, setNewProtPhone] = useState('');
  const [newProtType, setNewProtType] = useState<IssuedDocType>('declaracao_matricula');
  const [newProtNotes, setNewProtNotes] = useState('');

  // Pastas de Alunos
  const [dossierTab, setDossierTab] = useState<'actuais' | 'transferidos'>('actuais');
  const [dossierSearch, setDossierSearch] = useState('');
  const [activeDossierStudentId, setActiveDossierStudentId] = useState<string>(
    students[0]?.id || ''
  );

  // Arquivo da Escola
  const [archiveLifecycleTab, setArchiveLifecycleTab] = useState<'activo' | 'permanente'>('activo');
  const [archiveCategoryFilter, setArchiveCategoryFilter] = useState<string>('Todas');
  const [archiveSearch, setArchiveSearch] = useState('');
  const [showNewArchiveModal, setShowNewArchiveModal] = useState(false);
  const [newArchTitle, setNewArchTitle] = useState('');
  const [newArchCategory, setNewArchCategory] = useState<ArchiveCategory>('Documentos da Escola');
  const [newArchRelated, setNewArchRelated] = useState('');
  const [newArchNotes, setNewArchNotes] = useState('');
  const [newArchFileName, setNewArchFileName] = useState('');

  const backupImportRef = useRef<HTMLInputElement | null>(null);

  const showToast = (type: 'ok' | 'error', text: string) => {
    if (type === 'error') {
      triggerHaptic('warning');
      notifyError(text);
    } else {
      triggerHaptic('success');
      notifySuccess(text);
    }
  };

  const selectedStudent: SecretariatStudentInput | undefined = useMemo(() => {
    if (!students.length) return undefined;
    return students.find((s) => s.id === selectedStudentId) || students[0];
  }, [students, selectedStudentId]);

  const activeDossierStudent: SecretariatStudentInput | undefined = useMemo(() => {
    if (!students.length) return undefined;
    return students.find((s) => s.id === activeDossierStudentId) || students[0];
  }, [students, activeDossierStudentId]);

  const handleSelectDocType = (nextType: IssuedDocType) => {
    setSelectedDocType(nextType);
    setPurpose(DOC_TYPE_META[nextType].defaultPurpose);
  };

  const [signatureRevision, setSignatureRevision] = useState(0);
  useEffect(() => {
    const onSigUpdate = () => setSignatureRevision((v) => v + 1);
    window.addEventListener(SIGNATURE_UPDATED_EVENT, onSigUpdate);
    return () => window.removeEventListener(SIGNATURE_UPDATED_EVENT, onSigUpdate);
  }, []);

  const resolvedDirectorRegistry = useMemo(
    () => resolveSchoolDirectorSignature(schoolName),
    [schoolName, signatureRevision, currentUser?.signatureDataUrl, currentUser?.autoApplySignatureOnPdf]
  );
  const resolvedSecretaryRegistry = useMemo(
    () => resolveSchoolSecretarySignature(schoolName),
    [schoolName, signatureRevision, currentUser?.signatureDataUrl, currentUser?.autoApplySignatureOnPdf]
  );

  const effectiveDirectorSig =
    directorSignatureUrl ||
    resolvedDirectorRegistry.dataUrl ||
    (currentUser?.role === 'diretor' &&
    (!currentUser.schoolRole || currentUser.schoolRole === 'diretor_geral')
      ? currentUser.signatureDataUrl
      : undefined);
  const effectiveDirectorAuto =
    directorSignatureUrl !== undefined
      ? directorAutoApplySignature
      : resolvedDirectorRegistry.source !== 'none'
        ? resolvedDirectorRegistry.autoApply
        : currentUser?.role === 'diretor' &&
            (!currentUser.schoolRole || currentUser.schoolRole === 'diretor_geral')
          ? currentUser.autoApplySignatureOnPdf !== false
          : directorAutoApplySignature;

  const effectiveSecretarySig =
    secretarySignatureUrl ||
    resolvedSecretaryRegistry.dataUrl ||
    (currentUser?.schoolRole === 'secretario_escolar' ? currentUser.signatureDataUrl : undefined);
  const effectiveSecretaryAuto =
    secretarySignatureUrl !== undefined
      ? secretaryAutoApplySignature
      : resolvedSecretaryRegistry.source !== 'none'
        ? resolvedSecretaryRegistry.autoApply
        : currentUser?.schoolRole === 'secretario_escolar'
          ? currentUser.autoApplySignatureOnPdf !== false
          : secretaryAutoApplySignature;

  const previewContent = useMemo(() => {
    const stu: SecretariatStudentInput = selectedStudent || {
      id: 'EX-001',
      name: 'Seleccione um Aluno',
      gradeClass: '4.ª Classe',
      turma: 'A',
      shift: shiftOverride,
      schoolName,
    };
    return buildAngolanDocumentContent({
      type: selectedDocType,
      student: stu,
      schoolName,
      municipality,
      province,
      academicYear: governance.academicYear,
      shiftOverride,
      purpose,
      destinationSchool,
      meetingDate,
      meetingTime,
      meetingLocation,
      meetingSubject,
      docCode: nextCode('SEC', issuedDocs.length),
      directorName: governance.directorName || directorName || 'Direcção da Escola',
      secretaryName: governance.secretaryName || secretaryName || actorFullName,
      directorTitle: governance.defaultDirectorTitle,
      secretaryTitle: governance.defaultSecretaryTitle,
      grades: selectedStudent ? gradesMap[selectedStudent.id] : undefined,
      directorSignatureUrl: effectiveDirectorSig,
      directorAutoApplySignature: effectiveDirectorAuto,
      secretarySignatureUrl: effectiveSecretarySig,
      secretaryAutoApplySignature: effectiveSecretaryAuto,
    });
  }, [
    actorFullName,
    destinationSchool,
    directorName,
    effectiveDirectorAuto,
    effectiveDirectorSig,
    effectiveSecretaryAuto,
    effectiveSecretarySig,
    governance,
    gradesMap,
    issuedDocs.length,
    meetingDate,
    meetingLocation,
    meetingSubject,
    meetingTime,
    municipality,
    province,
    purpose,
    schoolName,
    secretaryName,
    selectedDocType,
    selectedStudent,
    shiftOverride,
  ]);

  const handleIssueDocument = async () => {
    if (!selectedStudent) {
      showToast('error', 'Seleccione um aluno para emitir o documento.');
      return;
    }
    const meta = DOC_TYPE_META[selectedDocType];
    if (meta.requiresDestinationSchool && !destinationSchool.trim()) {
      showToast('error', 'Informe a escola de destino para emitir a Guia de Transferência.');
      return;
    }

    setIsIssuing(true);
    try {
      const code = nextCode('SEC', issuedDocs.length);
      const protCode = nextCode('PROT', protocols.length);
      const nowIso = new Date().toISOString();

      await exportAngolanOfficialDocumentPdf(
        {
          type: selectedDocType,
          student: selectedStudent,
          schoolName,
          municipality,
          province,
          academicYear: governance.academicYear,
          shiftOverride,
          purpose,
          destinationSchool: destinationSchool.trim() || undefined,
          meetingDate,
          meetingTime,
          meetingLocation,
          meetingSubject,
          docCode: code,
          issuedAt: nowIso,
          directorName: governance.directorName || directorName || 'Direcção da Escola',
          secretaryName: governance.secretaryName || secretaryName || actorFullName,
          directorTitle: governance.defaultDirectorTitle,
          secretaryTitle: governance.defaultSecretaryTitle,
          grades: gradesMap[selectedStudent.id],
          directorSignatureUrl: effectiveDirectorSig,
          directorAutoApplySignature: effectiveDirectorAuto,
          secretarySignatureUrl: effectiveSecretarySig,
          secretaryAutoApplySignature: effectiveSecretaryAuto,
        },
        'download'
      );

      const newDoc: SecretariatDocRecord = {
        id: `doc_${Date.now()}`,
        code,
        type: selectedDocType,
        typeLabel: meta.label,
        studentId: selectedStudent.id,
        studentName: selectedStudent.name,
        gradeClass: selectedStudent.gradeClass || '-',
        turma: selectedStudent.turma || 'A',
        shift: shiftOverride,
        schoolName,
        purpose,
        destinationSchool: destinationSchool.trim() || undefined,
        meetingDate: meta.requiresMeetingDetails ? meetingDate : undefined,
        meetingTime: meta.requiresMeetingDetails ? meetingTime : undefined,
        meetingLocation: meta.requiresMeetingDetails ? meetingLocation : undefined,
        meetingSubject: meta.requiresMeetingDetails ? meetingSubject : undefined,
        issuedAt: nowIso,
        issuedBy: actorFullName,
        support: meta.support,
        slaLabel: meta.slaLabel,
        academicYear: governance.academicYear,
      };
      const nextDocs = [newDoc, ...issuedDocs];
      setIssuedDocs(nextDocs);
      writeJson(storageKeys.docs, nextDocs);

      // Criar entrada automática no Protocolo (Pedidos e Entregas)
      const newProt: ProtocolEntry = {
        id: `prot_${Date.now()}`,
        code: protCode,
        linkedDocCode: code,
        docType: selectedDocType,
        docTypeLabel: meta.shortLabel,
        studentId: selectedStudent.id,
        studentName: selectedStudent.name,
        requesterName: selectedStudent.guardianName || selectedStudent.name,
        requesterPhone: selectedStudent.guardianPhone,
        requestedAt: nowIso,
        updatedAt: nowIso,
        status: 'pronto',
        notes: purpose,
      };
      const nextProtocols = [newProt, ...protocols];
      setProtocols(nextProtocols);
      writeJson(storageKeys.protocol, nextProtocols);

      // Criar cópia no Arquivo da Escola (transferências vão para permanente)
      const isTransfer = Boolean(meta.changesStudentStatusToTransferred);
      const newArchive: ArchiveEntry = {
        id: `arch_${Date.now()}`,
        code,
        title: `${meta.shortLabel} — ${selectedStudent.name}`,
        category: 'Vida do Aluno',
        lifecycle: isTransfer && governance.autoArchiveTransfers ? 'permanente' : 'activo',
        relatedName: selectedStudent.name,
        fileName: `${code}.pdf`,
        archivedAt: nowIso,
        archivedBy: actorFullName,
        notes: isTransfer
          ? `Transferido para: ${destinationSchool.trim()}`
          : purpose,
      };
      const nextArchives = [newArchive, ...archives];
      setArchives(nextArchives);
      writeJson(storageKeys.archive, nextArchives);

      // Actualizar situação do aluno para transferido se Guia de Transferência
      if (isTransfer && onUpdateStudentStatus) {
        onUpdateStudentStatus(selectedStudent, 'transferido');
      }

      // Auditoria local
      AuditLogger.log({
        action: isTransfer ? 'STUDENT_UPDATE' : 'STUDENT_CREATE',
        severity: 'INFO',
        actorId: currentUser?.id || 'secretaria',
        actorEmail: currentUser?.email,
        actorRole: currentUser?.schoolRole || currentUser?.role || 'diretor',
        targetId: selectedStudent.id,
        targetType: 'secretaria_documento',
        schoolId: currentUser?.schoolId,
        details: `Emitido ${meta.label} (${code}) para ${selectedStudent.name}, Protocolo ${protCode}`,
      });

      setLastIssuedSeal({
        code,
        protocolCode: protCode,
        docLabel: meta.shortLabel,
        studentName: selectedStudent.name,
        gradeClass: selectedStudent.gradeClass,
        turma: selectedStudent.turma,
        timestampIso: new Date().toISOString(),
      });
      triggerHaptic('seal');
      showToast(
        'ok',
        `${meta.shortLabel} ${code} emitida! Protocolo ${protCode} criado e PDF transferido.`
      );
    } catch (err) {
      triggerHaptic('warning');
      showToast(
        'error',
        getUserFriendlyExportError(err, 'Não foi possível gerar o documento PDF oficial.')
      );
    } finally {
      setIsIssuing(false);
    }
  };

  const handleAdvanceProtocol = (entry: ProtocolEntry) => {
    const nextStatus = PROTOCOL_NEXT_STATUS[entry.status];
    if (!nextStatus) return;
    const updated = protocols.map((p) =>
      p.id === entry.id
        ? { ...p, status: nextStatus, updatedAt: new Date().toISOString() }
        : p
    );
    setProtocols(updated);
    writeJson(storageKeys.protocol, updated);
    showToast(
      'ok',
      `Pedido ${entry.code} actualizado para "${PROTOCOL_STATUS_LABELS[nextStatus]}".`
    );
  };

  const handleCreateProtocol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProtStudent.trim()) return;
    const nowIso = new Date().toISOString();
    const created: ProtocolEntry = {
      id: `prot_${Date.now()}`,
      code: nextCode('PROT', protocols.length),
      docType: newProtType,
      docTypeLabel: DOC_TYPE_META[newProtType].shortLabel,
      studentName: newProtStudent.trim(),
      requesterName: newProtName.trim() || newProtStudent.trim(),
      requesterPhone: newProtPhone.trim() || undefined,
      requestedAt: nowIso,
      updatedAt: nowIso,
      status: 'recebido',
      notes: newProtNotes.trim() || undefined,
    };
    const next = [created, ...protocols];
    setProtocols(next);
    writeJson(storageKeys.protocol, next);
    setShowNewProtocolModal(false);
    setNewProtName('');
    setNewProtStudent('');
    setNewProtPhone('');
    setNewProtNotes('');
    showToast('ok', `Pedido ${created.code} registado na fila da secretaria.`);
  };

  const handleToggleChecklistItem = (
    studentId: string,
    key: keyof StudentChecklistSnapshot,
    fileName?: string
  ) => {
    const existing = checklists[studentId] || {};
    const prev = existing[key];
    const nextItem = fileName
      ? { ok: true, fileName, updatedAt: new Date().toISOString() }
      : { ok: !prev?.ok, fileName: prev?.fileName, updatedAt: new Date().toISOString() };
    const nextMap = {
      ...checklists,
      [studentId]: { ...existing, [key]: nextItem },
    };
    setChecklists(nextMap);
    writeJson(storageKeys.checklists, nextMap);
  };

  const handleCreateArchiveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newArchTitle.trim()) return;
    const nowIso = new Date().toISOString();
    const entry: ArchiveEntry = {
      id: `arch_${Date.now()}`,
      code: nextCode('ARQ', archives.length),
      title: newArchTitle.trim(),
      category: newArchCategory,
      lifecycle: archiveLifecycleTab,
      relatedName: newArchRelated.trim() || undefined,
      fileName: newArchFileName.trim() || undefined,
      archivedAt: nowIso,
      archivedBy: actorFullName,
      notes: newArchNotes.trim() || undefined,
    };
    const next = [entry, ...archives];
    setArchives(next);
    writeJson(storageKeys.archive, next);
    setShowNewArchiveModal(false);
    setNewArchTitle('');
    setNewArchRelated('');
    setNewArchNotes('');
    setNewArchFileName('');
    showToast('ok', `Registo ${entry.code} guardado no Arquivo da Escola.`);
  };

  const handleToggleArchiveLifecycle = (entry: ArchiveEntry) => {
    const nextLife = entry.lifecycle === 'activo' ? 'permanente' : 'activo';
    const next = archives.map((a) => (a.id === entry.id ? { ...a, lifecycle: nextLife } : a));
    setArchives(next);
    writeJson(storageKeys.archive, next);
    showToast(
      'ok',
      nextLife === 'permanente'
        ? `${entry.code} movido para Arquivo Permanente (Arquivo Morto).`
        : `${entry.code} restaurado para Arquivo Activo.`
    );
  };

  const handleSaveGovernance = (patch: Partial<SecretariatGovernance>) => {
    const next = { ...governance, ...patch };
    setGovernance(next);
    writeJson(storageKeys.governance, next);
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      schoolName,
      issuedDocs,
      protocols,
      archives,
      checklists,
      governance,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `secretaria-sigre-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('ok', 'Cópia de segurança JSON da secretaria exportada.');
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'));
        if (Array.isArray(data.issuedDocs)) {
          setIssuedDocs(data.issuedDocs);
          writeJson(storageKeys.docs, data.issuedDocs);
        }
        if (Array.isArray(data.protocols)) {
          setProtocols(data.protocols);
          writeJson(storageKeys.protocol, data.protocols);
        }
        if (Array.isArray(data.archives)) {
          setArchives(data.archives);
          writeJson(storageKeys.archive, data.archives);
        }
        if (data.checklists && typeof data.checklists === 'object') {
          setChecklists(data.checklists);
          writeJson(storageKeys.checklists, data.checklists);
        }
        if (data.governance && typeof data.governance === 'object') {
          const nextGov = { ...defaultGovernance, ...data.governance };
          setGovernance(nextGov);
          writeJson(storageKeys.governance, nextGov);
        }
        showToast('ok', 'Cópia de segurança da secretaria restaurada com sucesso.');
      } catch {
        showToast('error', 'Ficheiro de backup inválido.');
      }
    };
    reader.readAsText(file);
  };

  const pendingProtocolsCount = protocols.filter((p) => p.status !== 'entregue').length;
  const filteredProtocols = useMemo(() => {
    const q = protocolSearch.trim().toLowerCase();
    return protocols.filter((p) => {
      if (protocolFilter === 'pendentes' && p.status === 'entregue') return false;
      if (protocolFilter === 'entregues' && p.status !== 'entregue') return false;
      if (!q) return true;
      return `${p.code} ${p.studentName} ${p.requesterName} ${p.docTypeLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [protocolFilter, protocolSearch, protocols]);

  const filteredDossierStudents = useMemo(() => {
    const q = dossierSearch.trim().toLowerCase();
    return students.filter((s) => {
      const isTrans = /transferid/i.test(String(s.status || ''));
      if (dossierTab === 'actuais' && isTrans) return false;
      if (dossierTab === 'transferidos' && !isTrans) return false;
      if (!q) return true;
      return `${s.name} ${s.gradeClass || ''} ${s.turma || ''} ${s.processNumber || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [dossierSearch, dossierTab, students]);

  const filteredArchives = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return archives.filter((a) => {
      if (a.lifecycle !== archiveLifecycleTab) return false;
      if (archiveCategoryFilter !== 'Todas' && a.category !== archiveCategoryFilter) return false;
      if (!q) return true;
      return `${a.code} ${a.title} ${a.relatedName || ''} ${a.notes || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [archiveCategoryFilter, archiveLifecycleTab, archiveSearch, archives]);

  const topCards: Array<{
    id: SecretariatView;
    title: string;
    subtitle: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      id: 'emissao',
      title: 'Passar Documento',
      subtitle: '6 modelos oficiais',
      count: issuedDocs.length,
      icon: <SigreIcon name="description" size={18} />,
    },
    {
      id: 'protocolo',
      title: 'Pedidos e Entregas',
      subtitle: 'Em fila de entrega',
      count: pendingProtocolsCount,
      icon: <SigreIcon name="fact_check" size={18} />,
    },
    {
      id: 'dossie_unico',
      title: 'Pastas de Alunos',
      subtitle: 'Dossiês digitais',
      count: students.length,
      icon: <SigreIcon name="folder_open" size={18} />,
    },
    {
      id: 'arquivo',
      title: 'Arquivo da Escola',
      subtitle: 'Activos e permanentes',
      count: archives.length,
      icon: <SigreIcon name="inventory_2" size={18} />,
    },
  ];

  const activeChecklistItems: Array<{
    key: keyof StudentChecklistSnapshot;
    label: string;
  }> = [
    { key: 'biOrCedula', label: 'Bilhete de Identidade / Cédula Pessoal' },
    { key: 'boletimNotas', label: 'Boletim de Notas / Certificado Anterior' },
    { key: 'fotosTipoPasse', label: 'Fotografias Tipo Passe' },
    { key: 'cartaoVacinas', label: 'Cartão de Vacinas' },
    { key: 'comprovativoMorada', label: 'Comprovativo de Morada / Encarregado' },
  ];

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5">
      {/* Cabeçalho principal */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#1E2024] leading-tight">
            Secretaria Escolar
          </h1>
          <p className="text-[13px] text-[#6E6E73] mt-0.5">
            {schoolName} — Emissão e arquivo digital
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setView('seguranca');
          }}
          className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-[13px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
            view === 'seguranca'
              ? 'bg-[#1E2024] text-white border-[#1E2024]'
              : 'bg-white text-[#1E2024] border-[#E8E8ED] hover:bg-[#F3F5F8]'
          }`}
        >
          <SigreIcon name="settings" size={16} />
          Definições
        </button>
      </div>

      {/* 4 Cartões de Navegação / KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {topCards.map((card) => {
          const active = view === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setView(card.id);
              }}
              className={`text-left rounded-[20px] border p-4 transition-all active:scale-[0.97] cursor-pointer ${
                active
                  ? 'bg-white border-[#E05A4F] shadow-[var(--shadow-soft-card)]'
                  : 'bg-white border-[#E8E8ED] hover:border-[#6E6E73]/40 shadow-[var(--shadow-soft-card)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    active ? 'bg-[#FDECEB] text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'
                  }`}
                >
                  {card.icon}
                </span>
                <span className="text-[20px] font-bold tabular-nums text-[#1E2024]">
                  {card.count}
                </span>
              </div>
              <p className="text-[13.5px] font-semibold text-[#1E2024] leading-tight">
                {card.title}
              </p>
              <p className="text-[11.5px] text-[#6E6E73] mt-0.5">{card.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* VISTA 1 — EMISSÃO (PASSAR DOCUMENTO) */}
      {view === 'emissao' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E8E8ED] rounded-[24px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-[#1E2024]">Emitir Documento</h2>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  {DOC_TYPE_META[selectedDocType].support} · {DOC_TYPE_META[selectedDocType].slaLabel}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Tipo de Documento */}
              <div className="md:col-span-5">
                <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                  Modelo de Documento
                </label>
                <select
                  value={selectedDocType}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    handleSelectDocType(e.target.value as IssuedDocType);
                  }}
                  className="w-full h-11 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8]/60 px-3 text-[13.5px] font-medium text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                >
                  {DOC_TYPE_ORDER.map((typeKey) => (
                    <option key={typeKey} value={typeKey}>
                      {DOC_TYPE_META[typeKey].label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Aluno */}
              <div className="md:col-span-4">
                <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                  Aluno(a)
                </label>
                <select
                  value={selectedStudent?.id || ''}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    setSelectedStudentId(e.target.value);
                  }}
                  className="w-full h-11 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8]/60 px-3 text-[13.5px] font-medium text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                >
                  {students.length === 0 ? (
                    <option value="">Sem alunos registados</option>
                  ) : (
                    students.map((stu) => (
                      <option key={stu.id} value={stu.id}>
                        {stu.name} ({stu.gradeClass || '—'})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Turno segmentado */}
              <div className="md:col-span-3">
                <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                  Turno
                </label>
                <div className="grid grid-cols-3 h-11 rounded-xl bg-[#F3F5F8] p-1 border border-[#E8E8ED]">
                  {(['Manhã', 'Tarde', 'Noite'] as const).map((turno) => (
                    <button
                      key={turno}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setShiftOverride(turno);
                      }}
                      className={`rounded-lg text-[12px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                        shiftOverride === turno
                          ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                          : 'text-[#6E6E73] hover:text-[#1E2024]'
                      }`}
                    >
                      {turno}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Escola de destino (Transferência) */}
            {DOC_TYPE_META[selectedDocType].requiresDestinationSchool && (
              <div>
                <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                  Escola de Destino *
                </label>
                <input
                  type="text"
                  value={destinationSchool}
                  onChange={(e) => setDestinationSchool(e.target.value)}
                  placeholder="Ex.: Escola Primária n.º 12 do Bairro Popular"
                  className="w-full h-11 rounded-xl border border-[#E8E8ED] bg-white px-3.5 text-[13.5px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                />
              </div>
            )}

            {/* Detalhes da Convocatória */}
            {DOC_TYPE_META[selectedDocType].requiresMeetingDetails && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                    Data da Reunião
                  </label>
                  <input
                    type="text"
                    value={meetingDate}
                    onChange={(e) => setMeetingDate(e.target.value)}
                    placeholder="DD/MM/AAAA"
                    className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                    Hora
                  </label>
                  <input
                    type="text"
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    placeholder="09:00"
                    className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                    Local
                  </label>
                  <input
                    type="text"
                    value={meetingLocation}
                    onChange={(e) => setMeetingLocation(e.target.value)}
                    className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                    Assunto
                  </label>
                  <input
                    type="text"
                    value={meetingSubject}
                    onChange={(e) => setMeetingSubject(e.target.value)}
                    className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
                  />
                </div>
              </div>
            )}

            {/* Finalidade + Sugestões rápidas */}
            <div>
              <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                Finalidade
              </label>
              <input
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Escreva a finalidade ou escolha uma opção rápida abaixo"
                className="w-full h-11 rounded-xl border border-[#E8E8ED] bg-white px-3.5 text-[13.5px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
              <div className="flex flex-wrap gap-2 mt-2.5">
                {DOC_TYPE_META[selectedDocType].purposePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setPurpose(preset);
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-[12px] font-medium transition-all active:scale-[0.97] cursor-pointer ${
                      purpose === preset
                        ? 'bg-[#FDECEB] border-[#E05A4F]/50 text-[#C94237]'
                        : 'bg-[#F3F5F8] border-[#E8E8ED] text-[#6E6E73] hover:text-[#1E2024]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E8E8ED] ${
                isKeyboardOpen ? 'max-md:hidden' : ''
              }`}
            >
              <p className="text-[12px] text-[#6E6E73]">
                Gera código <strong className="text-[#1E2024]">SEC-{governance.academicYear}-XXX</strong> e protocolo automático.
              </p>
              <ActionProgressButton
                type="button"
                variant="primary"
                size="md"
                actionKey={`secretaria-issue-${selectedDocType}-${selectedStudent?.id || 'none'}`}
                onClick={handleIssueDocument}
                busy={isIssuing}
                disabled={!selectedStudent}
                label="Emitir e Baixar PDF"
                busyLabel="A gerar PDF..."
                icon={<SigreIcon name="download" size={16} />}
              />
            </div>
          </div>

          {lastIssuedSeal && (
            <InstitutionalSealCard
              variant="success"
              badgeLabel="DOCUMENTO OFICIAL EMITIDO"
              title={`${lastIssuedSeal.docLabel} Emitida`}
              subtitle={`${lastIssuedSeal.studentName} · ${lastIssuedSeal.gradeClass}, Turma ${lastIssuedSeal.turma}`}
              metrics={[
                { label: 'Código', value: lastIssuedSeal.code, tone: 'neutral' },
                { label: 'Protocolo', value: lastIssuedSeal.protocolCode, tone: 'neutral' },
              ]}
              signerName={directorName || 'Direcção Escolar'}
              signerRole="Director(a) da Escola"
              schoolName={schoolName}
              timestampIso={lastIssuedSeal.timestampIso}
              authenticityCode={lastIssuedSeal.code}
              primaryAction={{
                label: 'Abrir / Imprimir A4',
                icon: 'print',
                onClick: () => setPreviewExpanded(true),
              }}
              secondaryAction={{
                label: 'Emitir novo documento',
                icon: 'add',
                onClick: () => setLastIssuedSeal(null),
              }}
            />
          )}

          {/* Pré-visualização A4 ao vivo */}
          <div className="bg-white border border-[#E8E8ED] rounded-[24px] p-4 sm:p-6 shadow-[var(--shadow-soft-card)]">
            <AngolanDocumentPreview
              content={previewContent}
              expanded={previewExpanded}
              onToggleExpand={() => setPreviewExpanded((prev) => !prev)}
            />
          </div>

          {/* Histórico de Documentos Emitidos */}
          {issuedDocs.length > 0 && (
            <SoftTableShell
              header={
                <h3 className="text-[14.5px] font-bold text-[#1E2024] flex items-center gap-2">
                  <SigreIcon name="history" size={16} className="text-[#E05A4F]" />
                  Últimos Documentos Emitidos ({issuedDocs.length})
                </h3>
              }
            >
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#E8E8ED] bg-[#F3F5F8] text-[11.5px] uppercase text-[#6E6E73]">
                    <th className="py-2.5 px-4 font-semibold">Código</th>
                    <th className="py-2.5 px-4 font-semibold">Documento</th>
                    <th className="py-2.5 px-4 font-semibold">Aluno</th>
                    <th className="py-2.5 px-4 font-semibold">Classe / Turno</th>
                    <th className="py-2.5 px-4 font-semibold">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {issuedDocs.slice(0, 12).map((d) => (
                    <tr key={d.id} className="hover:bg-[#F3F5F8]/60 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#1E2024] whitespace-nowrap">
                        {d.code}
                      </td>
                      <td className="py-2.5 px-4 text-[#1E2024]">{d.typeLabel}</td>
                      <td className="py-2.5 px-4 font-medium text-[#1E2024]">{d.studentName}</td>
                      <td className="py-2.5 px-4 text-[#6E6E73]">
                        {d.gradeClass}, {d.shift}
                      </td>
                      <td className="py-2.5 px-4 text-[#6E6E73] whitespace-nowrap">
                        {formatAngolanNumericDate(d.issuedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SoftTableShell>
          )}
        </div>
      )}

      {/* VISTA 2 — PEDIDOS E ENTREGAS (PROTOCOLO) */}
      {view === 'protocolo' && (
        <div className="bg-white border border-[#E8E8ED] rounded-[24px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-[#1E2024]">Pedidos e Entregas</h2>
              <p className="text-[12.5px] text-[#6E6E73]">
                Recebido → Em Conferência → Pronto → Entregue
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setShowNewProtocolModal(true);
              }}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="add" size={16} />
              Anotar Pedido
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-[#F3F5F8] p-1 border border-[#E8E8ED]">
              {(
                [
                  { id: 'pendentes', label: 'Por Entregar' },
                  { id: 'entregues', label: 'Entregues' },
                  { id: 'todos', label: 'Todos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setProtocolFilter(tab.id);
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                    protocolFilter === tab.id
                      ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={protocolSearch}
                onChange={(e) => setProtocolSearch(e.target.value)}
                placeholder="Pesquisar código ou aluno..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E8E8ED] text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>
          </div>

          {filteredProtocols.length === 0 ? (
            <div className="py-12 text-center text-[#6E6E73] text-[13px]">
              Nenhum pedido encontrado nesta vista.
            </div>
          ) : (
            <div className="divide-y divide-[#E8E8ED]">
              {filteredProtocols.map((p) => {
                const nextStatus = PROTOCOL_NEXT_STATUS[p.status];
                return (
                  <div
                    key={p.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[12.5px] font-bold text-[#1E2024]">
                          {p.code}
                        </span>
                        {p.linkedDocCode && (
                          <span className="text-[11px] font-mono text-[#6E6E73] bg-[#F3F5F8] px-2 py-0.5 rounded-md border border-[#E8E8ED]">
                            {p.linkedDocCode}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            p.status === 'entregue'
                              ? 'bg-[#F3F5F8] border-[#E8E8ED] text-[#6E6E73]'
                              : p.status === 'pronto'
                                ? 'bg-[#FDECEB] border-[#E05A4F]/40 text-[#C94237]'
                                : 'bg-white border-[#E8E8ED] text-[#1E2024]'
                          }`}
                        >
                          {PROTOCOL_STATUS_LABELS[p.status]}
                        </span>
                      </div>
                      <p className="text-[13.5px] font-semibold text-[#1E2024] mt-1">
                        {p.docTypeLabel} — {p.studentName}
                      </p>
                      <p className="text-[12px] text-[#6E6E73]">
                        Solicitante: {p.requesterName}
                        {p.requesterPhone ? `, ${p.requesterPhone}` : ''} ·{' '}
                        {formatAngolanNumericDate(p.requestedAt)}
                      </p>
                    </div>

                    {nextStatus && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          handleAdvanceProtocol(p);
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-[12.5px] font-semibold text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name="check" size={14} className="text-[#E05A4F]" />
                        Marcar {PROTOCOL_STATUS_LABELS[nextStatus]}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VISTA 3 — PASTAS DE ALUNOS (DOSSIÊ ÚNICO) */}
      {view === 'dossie_unico' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-white border border-[#E8E8ED] rounded-[24px] p-4 sm:p-5 shadow-[var(--shadow-soft-card)] space-y-3">
            <div className="inline-flex rounded-xl bg-[#F3F5F8] p-1 border border-[#E8E8ED]">
              {(
                [
                  { id: 'actuais', label: 'Actuais' },
                  { id: 'transferidos', label: 'Transferidos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setDossierTab(tab.id);
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                    dossierTab === tab.id
                      ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={dossierSearch}
                onChange={(e) => setDossierSearch(e.target.value)}
                placeholder="Procurar aluno..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E8E8ED] text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>

            <div className="max-h-[460px] overflow-y-auto divide-y divide-[#E8E8ED]">
              {filteredDossierStudents.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#6E6E73]">
                  Sem alunos nesta lista.
                </p>
              ) : (
                filteredDossierStudents.map((stu) => {
                  const active = activeDossierStudent?.id === stu.id;
                  return (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveDossierStudentId(stu.id);
                      }}
                      className={`w-full text-left px-3 py-3 rounded-xl transition-all active:scale-[0.99] cursor-pointer ${
                        active ? 'bg-[#FDECEB]/70' : 'hover:bg-[#F3F5F8]'
                      }`}
                    >
                      <p className="text-[13.5px] font-semibold text-[#1E2024] truncate">
                        {stu.name}
                      </p>
                      <p className="text-[12px] text-[#6E6E73]">
                        {stu.gradeClass || '—'}, Turma {stu.turma || 'A'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E8E8ED] rounded-[24px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] space-y-5">
            {!activeDossierStudent ? (
              <p className="text-[13px] text-[#6E6E73] py-10 text-center">
                Seleccione um aluno para abrir a pasta digital.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[17px] font-bold text-[#1E2024]">
                      {activeDossierStudent.name}
                    </h2>
                    <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                      {activeDossierStudent.gradeClass || '—'}, Turma{' '}
                      {activeDossierStudent.turma || 'A'}, Situação:{' '}
                      <strong className="text-[#1E2024]">
                        {activeDossierStudent.status || 'Activo'}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* Acções rápidas de documento */}
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      'declaracao_matricula',
                      'boletim_notas',
                      'certificado_habilitacoes',
                      'guia_transferencia',
                    ] as const
                  ).map((dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSelectedStudentId(activeDossierStudent.id);
                        handleSelectDocType(dt);
                        setView('emissao');
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8] hover:bg-[#FDECEB] hover:border-[#E05A4F]/40 hover:text-[#C94237] text-[12.5px] font-semibold text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="description" size={14} />
                      {DOC_TYPE_META[dt].shortLabel}
                    </button>
                  ))}
                </div>

                {/* Checklist de Matrícula (5 itens, metadados seguros sem base64) */}
                <div>
                  <h3 className="text-[13.5px] font-bold text-[#1E2024] mb-3">
                    Documentos do Processo de Matrícula
                  </h3>
                  <div className="space-y-2">
                    {activeChecklistItems.map((item) => {
                      const entry = checklists[activeDossierStudent.id]?.[item.key];
                      const ok = Boolean(entry?.ok);
                      return (
                        <div
                          key={item.key}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8E8ED] px-3.5 py-2.5 bg-[#FFFFFF]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleToggleChecklistItem(activeDossierStudent.id, item.key);
                            }}
                            className="flex items-center gap-2.5 text-left transition-transform active:scale-[0.98] cursor-pointer"
                          >
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                ok
                                  ? 'bg-[#E05A4F] border-[#E05A4F] text-white'
                                  : 'bg-white border-[#E8E8ED]'
                              }`}
                            >
                              {ok && <SigreIcon name="check" size={14} />}
                            </span>
                            <div>
                              <p className="text-[13px] font-medium text-[#1E2024]">
                                {item.label}
                              </p>
                              {entry?.fileName && (
                                <p className="text-[11px] text-[#6E6E73] font-mono">
                                  {entry.fileName}
                                </p>
                              )}
                            </div>
                          </button>

                          <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#E8E8ED] bg-[#F3F5F8] text-[11.5px] font-medium text-[#1E2024] cursor-pointer hover:bg-[#E8E8ED] transition-all active:scale-[0.97]">
                            <SigreIcon name="upload" size={12} />
                            Registar Anexo
                            <input
                              type="file"
                              className="hidden"
                              onChange={(ev) => {
                                const f = ev.target.files?.[0];
                                ev.target.value = '';
                                if (f) {
                                  handleToggleChecklistItem(
                                    activeDossierStudent.id,
                                    item.key,
                                    f.name
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* VISTA 4 — ARQUIVO DA ESCOLA */}
      {view === 'arquivo' && (
        <div className="bg-white border border-[#E8E8ED] rounded-[24px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-[#1E2024]">Arquivo da Escola</h2>
              <p className="text-[12.5px] text-[#6E6E73]">
                Processos activos e documentos permanentes
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setShowNewArchiveModal(true);
              }}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="add" size={16} />
              Guardar
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-[#F3F5F8] p-1 border border-[#E8E8ED]">
              {(
                [
                  { id: 'activo', label: 'Activos' },
                  { id: 'permanente', label: 'Permanente' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setArchiveLifecycleTab(tab.id);
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                    archiveLifecycleTab === tab.id
                      ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Pesquisar no arquivo..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E8E8ED] text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {['Todas', ...ARCHIVE_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setArchiveCategoryFilter(cat);
                }}
                className={`px-3 py-1.5 rounded-xl border text-[12px] font-medium transition-all active:scale-[0.97] cursor-pointer ${
                  archiveCategoryFilter === cat
                    ? 'bg-[#1E2024] text-white border-[#1E2024]'
                    : 'bg-[#F3F5F8] text-[#6E6E73] border-[#E8E8ED] hover:text-[#1E2024]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredArchives.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#6E6E73]">
              Sem documentos arquivados nesta secção.
            </div>
          ) : (
            <div className="divide-y divide-[#E8E8ED]">
              {filteredArchives.map((entry) => (
                <div
                  key={entry.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] font-bold text-[#1E2024]">
                        {entry.code}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#F3F5F8] border border-[#E8E8ED] text-[#6E6E73]">
                        {entry.category}
                      </span>
                    </div>
                    <p className="text-[13.5px] font-semibold text-[#1E2024] mt-1">
                      {entry.title}
                    </p>
                    <p className="text-[12px] text-[#6E6E73]">
                      {formatAngolanNumericDate(entry.archivedAt)}, por {entry.archivedBy}
                      {entry.notes ? `, ${entry.notes}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      handleToggleArchiveLifecycle(entry);
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-[12px] font-semibold text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
                  >
                    <SigreIcon name="inventory_2" size={14} />
                    {entry.lifecycle === 'activo' ? 'P/ Arquivo Morto' : 'Restaurar p/ Activos'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VISTA 5 — DEFINIÇÕES & SEGURANÇA */}
      {view === 'seguranca' && (
        <div className="bg-white border border-[#E8E8ED] rounded-[24px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E8E8ED]">
            <div>
              <h2 className="text-[16px] font-bold text-[#1E2024] flex items-center gap-2">
                <SigreIcon name="verified_user" size={20} className="text-[#E05A4F]" />
                Definições da Secretaria
              </h2>
              <p className="text-[12.5px] text-[#6E6E73]">
                Assinaturas, arquivo e cópias de segurança
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  handleExportBackup();
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-[12.5px] font-semibold text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="download" size={14} />
                Exportar Backup
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  backupImportRef.current?.click();
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[12.5px] font-semibold text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="upload" size={14} />
                Importar Backup
              </button>
              <input
                ref={backupImportRef}
                type="file"
                accept="application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                Nome do(a) Secretário(a) Escolar
              </label>
              <input
                type="text"
                value={governance.secretaryName}
                onChange={(e) => handleSaveGovernance({ secretaryName: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                Nome do(a) Director(a) da Escola
              </label>
              <input
                type="text"
                value={governance.directorName}
                onChange={(e) => handleSaveGovernance({ directorName: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">
                Ano Lectivo Oficial
              </label>
              <input
                type="text"
                value={governance.academicYear}
                onChange={(e) => handleSaveGovernance({ academicYear: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#E8E8ED]">
            {(
              [
                {
                  key: 'autoArchiveTransfers',
                  label: 'Arquivar guias de transferência automaticamente como Permanente',
                },
                { key: 'lockT1', label: 'Bloqueio trimestral do 1.º Trimestre' },
                { key: 'lockT2', label: 'Bloqueio trimestral do 2.º Trimestre' },
                { key: 'lockT3', label: 'Bloqueio trimestral do 3.º Trimestre' },
              ] as const
            ).map((opt) => (
              <label
                key={opt.key}
                className="flex items-center justify-between gap-4 py-1 cursor-pointer"
              >
                <span className="text-[13px] font-medium text-[#1E2024]">{opt.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(governance[opt.key])}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    handleSaveGovernance({ [opt.key]: e.target.checked });
                  }}
                  className="w-4.5 h-4.5 accent-[#E05A4F] cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="pt-3 border-t border-[#E8E8ED] flex items-center justify-between gap-3">
            <span className="text-[12px] text-[#6E6E73]">
              <SigreIcon name="task" size={14} className="inline mr-1" />
              {issuedDocs.length} documentos emitidos, {protocols.length} protocolos ·{' '}
              {archives.length} itens arquivados
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('warning');
                setIssuedDocs([]);
                writeJson(storageKeys.docs, []);
                showToast('ok', 'Histórico local de emissões limpo.');
              }}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6E6E73] hover:text-[#C94237] transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="delete" size={14} />
              Limpar histórico local
            </button>
          </div>
        </div>
      )}

      {/* Modal: Novo Pedido de Protocolo */}
      {showNewProtocolModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[140] bg-[#1E2024]/55 flex items-center justify-center p-4"
          onClick={() => setShowNewProtocolModal(false)}
        >
          <form
            onSubmit={handleCreateProtocol}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[24px] bg-white border border-[#E8E8ED] p-5 sm:p-6 space-y-4 shadow-[var(--shadow-soft-modal)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-[#1E2024]">Anotar Pedido</h3>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setShowNewProtocolModal(false);
                }}
                className="w-8 h-8 rounded-lg hover:bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>
            <select
              value={newProtType}
              onChange={(e) => setNewProtType(e.target.value as IssuedDocType)}
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            >
              {DOC_TYPE_ORDER.map((t) => (
                <option key={t} value={t}>
                  {DOC_TYPE_META[t].label}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={newProtStudent}
              onChange={(e) => setNewProtStudent(e.target.value)}
              placeholder="Nome do aluno *"
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <input
              type="text"
              value={newProtName}
              onChange={(e) => setNewProtName(e.target.value)}
              placeholder="Nome de quem solicitou"
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <input
              type="text"
              value={newProtPhone}
              onChange={(e) => setNewProtPhone(e.target.value)}
              placeholder="Telefone (+244 9XX XXX XXX)"
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <textarea
              rows={2}
              value={newProtNotes}
              onChange={(e) => setNewProtNotes(e.target.value)}
              placeholder="Observações (opcional)"
              className="w-full rounded-xl border border-[#E8E8ED] p-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setShowNewProtocolModal(false);
                }}
                className="h-10 px-4 rounded-xl border border-[#E8E8ED] text-[13px] font-medium text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                onClick={() => triggerHaptic('selection')}
                className="h-10 px-4 rounded-xl bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
              >
                Registar Pedido
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Guardar no Arquivo */}
      {showNewArchiveModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[140] bg-[#1E2024]/55 flex items-center justify-center p-4"
          onClick={() => setShowNewArchiveModal(false)}
        >
          <form
            onSubmit={handleCreateArchiveEntry}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[24px] bg-white border border-[#E8E8ED] p-5 sm:p-6 space-y-4 shadow-[var(--shadow-soft-modal)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-[#1E2024]">Guardar no Arquivo</h3>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setShowNewArchiveModal(false);
                }}
                className="w-8 h-8 rounded-lg hover:bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>
            <input
              type="text"
              required
              value={newArchTitle}
              onChange={(e) => setNewArchTitle(e.target.value)}
              placeholder="Título do documento *"
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <select
              value={newArchCategory}
              onChange={(e) => setNewArchCategory(e.target.value as ArchiveCategory)}
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            >
              {ARCHIVE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newArchRelated}
              onChange={(e) => setNewArchRelated(e.target.value)}
              placeholder="Aluno / Professor / Referência"
              className="w-full h-10 rounded-xl border border-[#E8E8ED] px-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8] text-[12px] font-medium text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer">
              <SigreIcon name="upload" size={14} />
              {newArchFileName || 'Associar nome do ficheiro'}
              <input
                type="file"
                className="hidden"
                onChange={(ev) => {
                  const f = ev.target.files?.[0];
                  if (f) setNewArchFileName(f.name);
                  ev.target.value = '';
                }}
              />
            </label>
            <textarea
              rows={2}
              value={newArchNotes}
              onChange={(e) => setNewArchNotes(e.target.value)}
              placeholder="Notas de arquivo (opcional)"
              className="w-full rounded-xl border border-[#E8E8ED] p-3 text-[13px] text-[#1E2024] focus:outline-none focus:border-[#E05A4F]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setShowNewArchiveModal(false);
                }}
                className="h-10 px-4 rounded-xl border border-[#E8E8ED] text-[13px] font-medium text-[#1E2024] transition-all active:scale-[0.97] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                onClick={() => triggerHaptic('selection')}
                className="h-10 px-4 rounded-xl bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
              >
                Guardar Registo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
