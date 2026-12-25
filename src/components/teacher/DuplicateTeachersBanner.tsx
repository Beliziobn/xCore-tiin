import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, GitMerge } from 'lucide-react';
import {
  findDuplicateTeacherGroups,
  type DuplicateTeacherGroup,
} from '../../utils/teacherIdentity';
import { mergeDuplicateTeacherGroup } from '../../utils/teacherStorage';
import { TeacherAccountStatusBadge, getTeacherAccountStatusMeta } from './TeacherAccountStatusBadge';

interface DuplicateTeachersBannerProps {
  teachers: any[];
  actorName: string;
  onMerged?: (message: string) => void;
}

const KEY_TYPE_LABEL: Record<DuplicateTeacherGroup['keyType'], string> = {
  bi: 'BI / NIF igual',
  numeroAgente: 'Nº de Agente igual',
  email: 'E-mail igual',
};

function getRecordDisplayName(rec: any): string {
  return String(rec?.nomeCompleto || rec?.name || rec?.registrationData?.nomeCompleto || 'Docente').trim();
}

function getRecordDisplayBi(rec: any): string {
  return String(rec?.biNif || rec?.bi || rec?.registrationData?.biNif || '—').trim();
}

function getRecordDisplayAgent(rec: any): string {
  return String(
    rec?.numeroAgente ||
      rec?.agentNumber ||
      rec?.registrationData?.numeroAgente ||
      ''
  ).trim();
}

function getRecordDisplaySchool(rec: any): string {
  return String(rec?.nomeEscola || rec?.schoolName || rec?.registrationData?.nomeEscola || '—').trim();
}

function getRecordDisplayEmail(rec: any): string {
  return String(rec?.email || rec?.registrationData?.email || '').trim();
}

function getGroupSignature(group: DuplicateTeacherGroup<any>): string {
  return `${group.keyType}:${group.keyValue}`;
}

export const DuplicateTeachersBanner: React.FC<DuplicateTeachersBannerProps> = ({
  teachers,
  actorName,
  onMerged,
}) => {
  const duplicateGroups = useMemo(() => findDuplicateTeacherGroups(teachers), [teachers]);
  const [expanded, setExpanded] = useState(false);
  const [selectedMasters, setSelectedMasters] = useState<Record<string, string>>({});
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [mergingAll, setMergingAll] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<string | null>(null);

  if (duplicateGroups.length === 0 && !localFeedback) {
    return null;
  }

  const pickDefaultMasterId = (group: DuplicateTeacherGroup<any>): string => {
    const sig = getGroupSignature(group);
    if (selectedMasters[sig]) return selectedMasters[sig];
    let bestId = String(group.records[0]?.id || '');
    let bestScore = -1;
    group.records.forEach((rec) => {
      const meta = getTeacherAccountStatusMeta(rec);
      const score = meta.percent + (meta.hasAccount ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestId = String(rec?.id || '');
      }
    });
    return bestId;
  };

  const handleMergeGroup = (group: DuplicateTeacherGroup<any>) => {
    const sig = getGroupSignature(group);
    setMergingKey(sig);
    try {
      const masterId = pickDefaultMasterId(group);
      const res = mergeDuplicateTeacherGroup(group.records, masterId, actorName);
      if (res) {
        const msg = `Registos unificados para "${res.master.nomeCompleto}" (${res.removedIds.length} duplicado${res.removedIds.length === 1 ? '' : 's'} removido${res.removedIds.length === 1 ? '' : 's'} sem perda de dados).`;
        setLocalFeedback(msg);
        onMerged?.(msg);
        setTimeout(() => setLocalFeedback(null), 5000);
      }
    } finally {
      setMergingKey(null);
    }
  };

  const handleMergeAll = () => {
    setMergingAll(true);
    try {
      let mergedGroupsCount = 0;
      let removedTotal = 0;
      for (const group of duplicateGroups) {
        const masterId = pickDefaultMasterId(group);
        const res = mergeDuplicateTeacherGroup(group.records, masterId, actorName);
        if (res) {
          mergedGroupsCount += 1;
          removedTotal += res.removedIds.length;
        }
      }
      if (mergedGroupsCount > 0) {
        const msg = `${mergedGroupsCount} grupo${mergedGroupsCount === 1 ? '' : 's'} unificado${mergedGroupsCount === 1 ? '' : 's'} (${removedTotal} duplicado${removedTotal === 1 ? '' : 's'} consolidado${removedTotal === 1 ? '' : 's'} com segurança).`;
        setLocalFeedback(msg);
        onMerged?.(msg);
        setExpanded(false);
        setTimeout(() => setLocalFeedback(null), 6000);
      }
    } finally {
      setMergingAll(false);
    }
  };

  if (duplicateGroups.length === 0 && localFeedback) {
    return (
      <div className="p-4 rounded-[20px] bg-white border border-[#E8E8ED] text-[#232529] text-xs font-semibold flex items-center gap-2.5 shadow-[var(--shadow-soft-card)]">
        <CheckCircle2 className="w-4 h-4 text-[#f75142] shrink-0" />
        <span>{localFeedback}</span>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-[24px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
            <AlertCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-[#232529]">
              {duplicateGroups.length}{' '}
              {duplicateGroups.length === 1
                ? 'possível duplicação docente detectada'
                : 'possíveis duplicações docentes detectadas'}
            </h3>
            <p className="text-[11px] sm:text-xs text-[#6E6E73] mt-0.5 leading-relaxed">
              Fichas com o mesmo BI, número de agente ou e-mail. Unifique em 1 clique preservando turmas, histórico e conta ligada.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="px-4 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <span>{expanded ? 'Ocultar' : 'Rever grupos'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {duplicateGroups.length > 1 ? (
            <button
              type="button"
              disabled={mergingAll}
              onClick={handleMergeAll}
              className="px-4 py-2 rounded-full bg-[#f75142] hover:brightness-95 active:scale-[0.97] text-white text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>{mergingAll ? 'A unificar...' : 'Unificar todos'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(mergingKey)}
              onClick={() => handleMergeGroup(duplicateGroups[0])}
              className="px-4 py-2 rounded-full bg-[#f75142] hover:brightness-95 active:scale-[0.97] text-white text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>{mergingKey ? 'A unificar...' : 'Unificar registos'}</span>
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="border-t border-[#E8E8ED] bg-[#FBFBFD] p-4 sm:p-5 space-y-4">
          {duplicateGroups.map((group) => {
            const sig = getGroupSignature(group);
            const activeMasterId = pickDefaultMasterId(group);

            return (
              <div
                key={sig}
                className="bg-white rounded-[20px] border border-[#E8E8ED] p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#f75142]/10 text-[#f75142] text-[10px] font-bold">
                      {KEY_TYPE_LABEL[group.keyType]}
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#232529] truncate">
                      {group.keyValue}
                    </span>
                    <span className="text-[11px] text-[#6E6E73]">
                      ({group.records.length} fichas)
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={mergingKey === sig || mergingAll}
                    onClick={() => handleMergeGroup(group)}
                    className="px-3.5 py-1.5 rounded-full bg-[#f75142] hover:brightness-95 active:scale-[0.97] text-white text-[11px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                  >
                    <GitMerge className="w-3 h-3" />
                    <span>{mergingKey === sig ? 'A unificar...' : 'Unificar grupo'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {group.records.map((rec: any) => {
                    const recId = String(rec?.id || '');
                    const isMaster = recId === activeMasterId;
                    const meta = getTeacherAccountStatusMeta(rec);
                    const agentNo = getRecordDisplayAgent(rec);
                    const email = getRecordDisplayEmail(rec);

                    return (
                      <label
                        key={recId}
                        onClick={() =>
                          setSelectedMasters((prev) => ({
                            ...prev,
                            [sig]: recId,
                          }))
                        }
                        className={`rounded-[16px] p-3 border cursor-pointer transition-all flex flex-col gap-1.5 ${
                          isMaster
                            ? 'bg-[#FBFBFD] border-[#232529]'
                            : 'bg-white border-[#E8E8ED] hover:border-[#383B42]/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="radio"
                              name={`master-${sig}`}
                              checked={isMaster}
                              onChange={() =>
                                setSelectedMasters((prev) => ({
                                  ...prev,
                                  [sig]: recId,
                                }))
                              }
                              className="accent-[#f75142] shrink-0"
                            />
                            <span className="text-xs font-bold text-[#232529] truncate">
                              {getRecordDisplayName(rec)}
                            </span>
                          </div>
                          <TeacherAccountStatusBadge teacher={rec} compact />
                        </div>

                        <div className="pl-6 text-[11px] text-[#6E6E73] space-y-0.5">
                          <p className="truncate">{getRecordDisplaySchool(rec)}</p>
                          <p className="font-mono text-[#383B42]">
                            BI: {getRecordDisplayBi(rec)}
                            {agentNo ? ` · Ag.: ${agentNo}` : ''}
                          </p>
                          {email && <p className="truncate">{email}</p>}
                          <p className="font-semibold text-[#232529]">
                            Completude: {meta.percent}%
                            {isMaster ? ' · Ficha principal' : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
