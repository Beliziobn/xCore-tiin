import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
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
      showToast?.('Apenas a Direcção da Escola pode confirmar o cumprimento.');
      return { ok: false, error: 'Perfil apenas de leitura.' };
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
      const msg = err?.message || 'Erro de comunicação ao actualizar estado.';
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
      <div className="w-full min-h-[60vh] flex items-center justify-center gap-2 text-sm text-[#6E6E73]">
        <Loader2 className="w-4 h-4 animate-spin text-[#f75142]" />
        <span>A carregar comunicados...</span>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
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
