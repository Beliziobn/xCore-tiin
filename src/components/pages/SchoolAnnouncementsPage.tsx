import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DemandEditalItem, DemandStatus } from '../../types/admin';
import { SchoolAnnouncementsReadingRoom } from '../admin/SchoolAnnouncementsReadingRoom';
import { buildDemandsAuthHeaders } from '../admin/adminUi';
import {
  ANNOUNCEMENTS_UPDATED_EVENT,
  fetchUnifiedAnnouncements,
  filterUnifiedDemandsForActor,
  readUnifiedAnnouncementsCache,
  updateUnifiedAnnouncementStatus,
  type UnifiedAnnouncementActor,
} from '../../services/announcementsUnifiedService';
import { isExpressApiAvailable } from '../../utils/apiAvailability';
import { invalidateDemandsCache } from '../../utils/dbCommunicationShield';

export interface SchoolAnnouncementsPageProps {
  viewerRole: 'diretor' | 'professor';
  schoolId?: string;
  schoolName?: string;
  userEmail?: string;
  currentUserName?: string;
  teacherId?: string;
  canConfirmCompliance?: boolean;
  onNavigateToSection?: (view: string) => void;
  showToast?: (message: string) => void;
}

export const SchoolAnnouncementsPage: React.FC<SchoolAnnouncementsPageProps> = ({
  viewerRole,
  schoolId,
  schoolName,
  userEmail,
  currentUserName,
  teacherId,
  canConfirmCompliance,
  onNavigateToSection,
  showToast,
}) => {
  const [demands, setDemands] = useState<DemandEditalItem[]>(() =>
    filterUnifiedDemandsForActor(readUnifiedAnnouncementsCache(), {
      role: viewerRole,
      schoolId,
      schoolName,
    })
  );
  const [loading, setLoading] = useState(() => demands.length === 0);

  const actor: UnifiedAnnouncementActor = useMemo(
    () => ({
      id: teacherId || userEmail || schoolId || viewerRole,
      name: currentUserName || userEmail || (viewerRole === 'diretor' ? 'Direcção Escolar' : 'Docente'),
      email: userEmail,
      role: viewerRole,
      scope: 'escola',
      schoolId,
      schoolName,
    }),
    [teacherId, userEmail, schoolId, schoolName, viewerRole, currentUserName]
  );

  const getOptionalExpressHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../firebase');
      if (auth?.currentUser && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        token = await auth.currentUser.getIdToken();
      }
    } catch {
      // fallback offline
    }
    return buildDemandsAuthHeaders({
      email: userEmail,
      role: viewerRole,
      schoolId,
      schoolName,
      token,
    });
  }, [userEmail, viewerRole, schoolId, schoolName]);

  const loadDemands = useCallback(async () => {
    const localFiltered = filterUnifiedDemandsForActor(readUnifiedAnnouncementsCache(), {
      role: viewerRole,
      schoolId,
      schoolName,
    });
    if (localFiltered.length > 0) {
      setDemands(localFiltered);
      setLoading(false);
    }
    try {
      const items = await fetchUnifiedAnnouncements({
        role: viewerRole,
        schoolId,
        schoolName,
      });
      setDemands(items);
    } catch {
      // mantém cache local offline
    } finally {
      setLoading(false);
    }
  }, [viewerRole, schoolId, schoolName]);

  useEffect(() => {
    void loadDemands();
    const onRealtimeUpdate = () => {
      setDemands(
        filterUnifiedDemandsForActor(readUnifiedAnnouncementsCache(), {
          role: viewerRole,
          schoolId,
          schoolName,
        })
      );
    };
    window.addEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onRealtimeUpdate);
    window.addEventListener('sigre-data-synced', onRealtimeUpdate);
    return () => {
      window.removeEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onRealtimeUpdate);
      window.removeEventListener('sigre-data-synced', onRealtimeUpdate);
    };
  }, [loadDemands, viewerRole, schoolId, schoolName]);

  const canConfirm =
    typeof canConfirmCompliance === 'boolean' ? canConfirmCompliance : viewerRole === 'diretor';

  const handleUpdateStatus = async (id: string, status: DemandStatus) => {
    if (!canConfirm) {
      const guidanceMsg =
        'Como docente, este comunicado serve para leitura e consulta; apenas a Direcção assina a confirmação de cumprimento.';
      showToast?.(guidanceMsg);
      return { ok: false, error: guidanceMsg };
    }
    try {
      const updated = await updateUnifiedAnnouncementStatus(id, status, actor);
      setDemands((prev) => prev.map((item) => (item.id === id ? updated : item)));
      invalidateDemandsCache();

      if (isExpressApiAvailable()) {
        void getOptionalExpressHeaders()
          .then((headers) =>
            fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ status }),
            })
          )
          .catch(() => {});
      }

      showToast?.(
        status === 'concluido'
          ? 'Cumprimento da escola confirmado e enviado à DME.'
          : 'Conhecimento registado com sucesso.'
      );
      return { ok: true };
    } catch (err: any) {
      console.warn('[SchoolAnnouncementsPage] Erro ao actualizar estado do comunicado:', err);
      const msg =
        'Não foi possível confirmar o registo deste comunicado agora — os seus dados permanecem seguros e pode tentar novamente em instantes.';
      showToast?.(msg);
      return { ok: false, error: msg };
    }
  };

  const handleQuickNavigate = (demandType: 'notas' | 'matriculas') => {
    if (!onNavigateToSection) return;
    if (demandType === 'notas') {
      onNavigateToSection(viewerRole === 'professor' ? 'professor-turma' : 'diretor-pautas');
      return;
    }
    if (demandType === 'matriculas') {
      onNavigateToSection(viewerRole === 'professor' ? 'professor-turma' : 'diretor-inscricoes');
    }
  };

  if (loading && demands.length === 0) {
    return (
      <div
        role="status"
        aria-label="A preparar folha oficial de comunicados"
        className="w-full min-h-[70vh] bg-[var(--sigre-bg)] px-4 sm:px-6 py-8 sm:py-10"
      >
        <div className="max-w-3xl mx-auto rounded-[20px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[0_12px_32px_rgba(30,32,36,0.06)] p-2">
          {/* Esqueleto de Folha Oficial A4 — Cabeçalho Institucional + Linhas de Despacho */}
          <div className="rounded-[15px] border border-[var(--sigre-border)] px-6 sm:px-10 py-8 sm:py-10 space-y-8 animate-pulse">
            <div className="flex flex-col items-center text-center space-y-3 pb-6 border-b border-[var(--sigre-border)]">
              <div className="w-12 h-12 rounded-2xl bg-[var(--sigre-bg)] border border-[var(--sigre-border)]" />
              <div className="h-3 w-48 rounded-full bg-[var(--sigre-border)]" />
              <div className="h-2.5 w-64 max-w-full rounded-full bg-[var(--sigre-bg)]" />
              <div className="h-5 w-72 max-w-full rounded-full bg-[var(--sigre-border)]/80 mt-2" />
            </div>

            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-[14px] bg-[var(--sigre-bg)]/60 border border-[var(--sigre-border)]/80 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="h-4 w-28 rounded-full bg-[var(--sigre-accent-soft)]" />
                  <div className="h-3 w-24 rounded-full bg-[var(--sigre-border)]" />
                </div>
                <div className="h-4 w-3/4 rounded-full bg-[var(--sigre-border)]" />
                <div className="space-y-2 pt-1">
                  <div className="h-3 w-full rounded-full bg-[var(--sigre-border)]/70" />
                  <div className="h-3 w-11/12 rounded-full bg-[var(--sigre-border)]/70" />
                  <div className="h-3 w-2/3 rounded-full bg-[var(--sigre-border)]/60" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[var(--sigre-surface)] pb-24 md:pb-12">
      <SchoolAnnouncementsReadingRoom
        demands={demands}
        viewerRole={viewerRole}
        schoolId={schoolId}
        schoolName={schoolName}
        teacherId={teacherId}
        canConfirmCompliance={canConfirm}
        onUpdateStatus={canConfirm ? handleUpdateStatus : undefined}
        onQuickNavigate={onNavigateToSection ? handleQuickNavigate : undefined}
      />
    </div>
  );
};
