import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { ModalShell } from '../ui/SigrePrimitives';
import {
  deleteRealTurmaConfirmed,
  getTurmaDeletionDependencies,
  type TurmaDeletionDependencies,
} from '../../services/schoolStructureService';
import type { UserAccount } from '../../types';

export interface DeleteTurmaTarget {
  turmaId: string;
  classe: string;
  turmaName: string;
  shift?: string;
  room?: string;
  schoolId?: string;
  schoolName?: string;
}

export interface DeleteTurmaConfirmModalProps {
  target: DeleteTurmaTarget | null;
  user: UserAccount | null | undefined;
  onClose: () => void;
  onDeleted: (info: {
    deletedId: string;
    classe: string;
    turmaName: string;
    affectedTeachers: number;
    affectedStudents: number;
  }) => void;
}

export const DeleteTurmaConfirmModal: React.FC<DeleteTurmaConfirmModalProps> = ({
  target,
  user,
  onClose,
  onDeleted,
}) => {
  const [deps, setDeps] = useState<TurmaDeletionDependencies | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setDeps(null);
      setConfirmUnlink(false);
      setErrorMsg(null);
      setIsDeleting(false);
      return;
    }
    const calculated = getTurmaDeletionDependencies({
      turmaId: target.turmaId,
      schoolId: target.schoolId,
      schoolName: target.schoolName,
      classe: target.classe,
      turmaName: target.turmaName,
    });
    setDeps(calculated);
    setConfirmUnlink(calculated.studentCount === 0);
    setErrorMsg(null);
    setIsDeleting(false);
  }, [target]);

  if (!target) return null;

  const hasStudents = (deps?.studentCount ?? 0) > 0;
  const hasTeachers = (deps?.teacherCount ?? 0) > 0;
  const hasMiniPautas = (deps?.miniPautaCount ?? 0) > 0;
  const canSubmit = !isDeleting && (!hasStudents || confirmUnlink);

  const handleConfirmDelete = async () => {
    if (!canSubmit) return;
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const res = await deleteRealTurmaConfirmed({
        turmaId: target.turmaId,
        schoolId: target.schoolId,
        schoolName: target.schoolName,
        classe: target.classe,
        turmaName: target.turmaName,
        unlinkStudents: hasStudents,
        user,
      });
      if (!res.ok || !res.data) {
        setErrorMsg(res.error || 'Não foi possível apagar esta turma. Tente novamente.');
        setIsDeleting(false);
        return;
      }
      onDeleted({
        deletedId: res.data.deletedId,
        classe: target.classe,
        turmaName: target.turmaName,
        affectedTeachers: res.data.affectedTeachers,
        affectedStudents: res.data.affectedStudents,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro inesperado ao apagar a turma.');
      setIsDeleting(false);
    }
  };

  return (
    <ModalShell
      id="delete-turma-confirm-modal"
      isOpen={Boolean(target)}
      onClose={() => {
        if (!isDeleting) onClose();
      }}
      closeOnEscape={!isDeleting}
      title="Apagar turma"
      icon={<Trash2 className="w-5 h-5 text-[#C94237]" />}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        <div className="rounded-[20px] bg-[#F5F5F7] p-4 space-y-1">
          <p className="text-sm font-bold text-[#232529]">
            {target.classe} — {target.turmaName}
          </p>
          <p className="text-xs text-[#6E6E73]">
            {[target.shift, target.room].filter(Boolean).join(' · ') || 'Estrutura escolar'}
          </p>
        </div>

        <div className="rounded-[20px] bg-white border border-[#E5E5EA] p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[#232529]">
            Ligações encontradas nesta turma
          </p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[14px] bg-[#F5F5F7] px-2 py-2.5">
              <p className="text-lg font-bold text-[#232529] tabular-nums">
                {deps?.studentCount ?? 0}
              </p>
              <p className="text-[11px] font-medium text-[#6E6E73]">Alunos</p>
            </div>
            <div className="rounded-[14px] bg-[#F5F5F7] px-2 py-2.5">
              <p className="text-lg font-bold text-[#232529] tabular-nums">
                {deps?.teacherCount ?? 0}
              </p>
              <p className="text-[11px] font-medium text-[#6E6E73]">Professores</p>
            </div>
            <div className="rounded-[14px] bg-[#F5F5F7] px-2 py-2.5">
              <p className="text-lg font-bold text-[#232529] tabular-nums">
                {deps?.miniPautaCount ?? 0}
              </p>
              <p className="text-[11px] font-medium text-[#6E6E73]">Mini-pautas</p>
            </div>
          </div>

          {hasTeachers && deps?.teacherNames && deps.teacherNames.length > 0 && (
            <p className="text-xs text-[#6E6E73]">
              Docente(s) a desvincular: <span className="font-semibold text-[#232529]">{deps.teacherNames.join(', ')}</span>
            </p>
          )}
        </div>

        {hasStudents ? (
          <div className="rounded-[20px] bg-[#FDECEB] border border-[#f75142]/25 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#C94237] shrink-0 mt-0.5" />
              <div className="text-xs text-[#232529] space-y-1">
                <p className="font-semibold text-[#C94237]">
                  Existem {deps?.studentCount} aluno(s) matriculado(s) nesta turma.
                </p>
                <p>
                  Os alunos e as notas existentes <strong>não serão apagados</strong>. Os alunos ficarão marcados como <strong>Sem turma</strong> para transferência posterior.
                </p>
              </div>
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmUnlink}
                onChange={(e) => setConfirmUnlink(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#C94237] accent-[#E05A4F] cursor-pointer"
              />
              <span className="text-xs font-medium text-[#232529]">
                Confirmo que pretendo apagar esta turma e desvincular os alunos e docentes ligados a ela.
              </span>
            </label>
          </div>
        ) : (
          <p className="text-xs text-[#6E6E73] px-1">
            {hasMiniPautas
              ? 'Esta turma não tem alunos activos. Os registos históricos de mini-pautas serão preservados.'
              : 'Esta turma não tem alunos activos e pode ser apagada com segurança.'}
          </p>
        )}

        {errorMsg && (
          <div className="rounded-[14px] bg-[#FDECEB] border border-[#f75142]/30 px-3.5 py-2.5 text-xs font-semibold text-[#C94237]">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#E5E5EA]">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="min-h-[42px] px-4 py-2 rounded-full bg-[#F5F5F7] hover:bg-[#E5E5EA] text-[#232529] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmDelete()}
            disabled={!canSubmit}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isDeleting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>A apagar...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Apagar turma</span>
              </>
            )}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
