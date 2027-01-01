import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DemandAudience, DemandEditalItem, DemandKind, DemandPriority, DemandStatus } from '../../../types/admin';
import { AdminDemandsTab } from '../../admin/AdminPeopleAndDemandsTabs';
import { buildDemandsAuthHeaders } from '../../admin/adminUi';
import type { SchoolDemandType, UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import {
  ANNOUNCEMENTS_UPDATED_EVENT,
  deleteUnifiedAnnouncement,
  fetchUnifiedAnnouncements,
  publishUnifiedAnnouncement,
  readUnifiedAnnouncementsCache,
  updateUnifiedAnnouncementStatus,
  type UnifiedAnnouncementActor,
} from '../../../services/announcementsUnifiedService';
import { isExpressApiAvailable } from '../../../utils/apiAvailability';
import { invalidateDemandsCache } from '../../../utils/dbCommunicationShield';

interface AdminAnnouncementsPageProps {
  onOpenGetStarted?: () => void;
  isLoggedIn?: boolean;
  onNavigateToGrades?: () => void;
  onNavigateToMatriculas?: () => void;
  showToast?: (message: string) => void;
  availableSchools?: Array<{ id: string; name: string }>;
  currentUserEmail?: string;
  currentUserName?: string;
  currentUserRole?: string;
  currentUser?: UserAccount | null;
}

export const AdminAnnouncementsPage: React.FC<AdminAnnouncementsPageProps> = ({
  showToast,
  availableSchools,
  currentUserEmail,
  currentUserName,
  currentUserRole = 'admin',
  currentUser = null,
}) => {
  const canManageNotices = !currentUser || hasCargoCapability(currentUser, 'canManageNotices');
  const noticeCargoLabel = currentUser
    ? currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel
    : undefined;

  const [demands, setDemands] = useState<DemandEditalItem[]>(() => readUnifiedAnnouncementsCache());
  const [fallbackSchools, setFallbackSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoading, setIsLoading] = useState(() => readUnifiedAnnouncementsCache().length === 0);

  const actor: UnifiedAnnouncementActor = useMemo(
    () => ({
      id: currentUser?.id || currentUserEmail || 'dme-admin',
      name: currentUserName || currentUser?.name || currentUserEmail || 'Dr. Manuel Augusto Quissanga',
      email: currentUserEmail || currentUser?.email,
      role: currentUserRole || currentUser?.role || 'admin',
      scope: currentUser?.scope || 'administracao',
      adminRole: currentUser?.adminRole,
      adminStaffRole: currentUser?.adminStaffRole,
      cargoTitle: noticeCargoLabel || currentUser?.cargoTitle,
      avatarUrl: currentUser?.avatarUrl,
    }),
    [currentUser, currentUserEmail, currentUserName, currentUserRole, noticeCargoLabel]
  );

  useEffect(() => {
    if (Array.isArray(availableSchools) && availableSchools.length > 0) return;
    if (!isExpressApiAvailable()) return;
    fetch('/api/public/portal-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.units)) {
          setFallbackSchools(data.units.map((u: any) => ({ id: String(u.id), name: String(u.name) })));
        }
      })
      .catch(() => {});
  }, [availableSchools]);

  const schools = useMemo(() => {
    const source =
      Array.isArray(availableSchools) && availableSchools.length > 0
        ? availableSchools
        : fallbackSchools;
    return source
      .filter((s) => s && s.name)
      .map((s) => ({ id: String(s.id || s.name), name: String(s.name).trim() }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-AO'));
  }, [availableSchools, fallbackSchools]);

  const getOptionalExpressHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../../firebase');
      if (auth?.currentUser && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        token = await auth.currentUser.getIdToken();
      }
    } catch {
      // ignore offline auth token fallback
    }
    const headers = buildDemandsAuthHeaders({
      email: currentUserEmail,
      role: currentUserRole,
      token,
    });
    const adminSubRole = currentUser?.adminStaffRole || currentUser?.adminRole;
    if (adminSubRole) {
      headers['x-sigre-actor-admin-role'] = adminSubRole;
    }
    return headers;
  }, [currentUserEmail, currentUserRole, currentUser?.adminStaffRole, currentUser?.adminRole]);

  const loadDemands = useCallback(async () => {
    const local = readUnifiedAnnouncementsCache();
    if (local.length > 0) {
      setDemands(local);
      setIsLoading(false);
    }
    try {
      const list = await fetchUnifiedAnnouncements({ role: 'admin' });
      setDemands(list);
    } catch {
      // mantém estado local se offline
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDemands();
    const onRealtimeUpdate = () => {
      setDemands(readUnifiedAnnouncementsCache());
    };
    window.addEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onRealtimeUpdate);
    window.addEventListener('sigre-data-synced', onRealtimeUpdate);
    return () => {
      window.removeEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onRealtimeUpdate);
      window.removeEventListener('sigre-data-synced', onRealtimeUpdate);
    };
  }, [loadDemands]);

  const handleCreateDemand = async (payload: {
    kind: DemandKind;
    demandType?: SchoolDemandType;
    title: string;
    description: string;
    priority: DemandPriority;
    targetSchoolIds: string[];
    targetSchoolNames: string[];
    targetAudiences: DemandAudience[];
    dueDate?: string;
    publishToBroadcast?: boolean;
    issuedBy?: string;
  }) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para publicar comunicados ou editais.' };
    }
    try {
      const created = await publishUnifiedAnnouncement(payload, actor);
      setDemands((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
      invalidateDemandsCache();

      // Espelho opcional best-effort para servidor Express local (nunca bloqueia Web/APK/EXE)
      if (isExpressApiAvailable()) {
        void getOptionalExpressHeaders()
          .then((headers) =>
            fetch('/api/admin/demands', {
              method: 'POST',
              headers,
              body: JSON.stringify(created),
            })
          )
          .catch(() => {});
      }

      showToast?.(`Publicado ${created.referenceCode}`);
      return { ok: true, item: created };
    } catch (err: any) {
      console.warn('[AdminAnnouncementsPage] Falha ao publicar comunicado:', err);
      return {
        ok: false,
        error:
          'Não foi possível confirmar a publicação do comunicado agora — os dados preenchidos continuam preservados e pode tentar novamente em instantes.',
      };
    }
  };

  const handleUpdateDemandStatus = async (id: string, status: DemandStatus) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para alterar comunicados ou editais.' };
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
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Não foi possível actualizar o estado.' };
    }
  };

  const handleDeleteDemand = async (id: string) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para eliminar comunicados ou editais.' };
    }
    try {
      await deleteUnifiedAnnouncement(id, actor);
      setDemands((prev) => prev.filter((item) => item.id !== id));
      invalidateDemandsCache();

      if (isExpressApiAvailable()) {
        void getOptionalExpressHeaders()
          .then((headers) =>
            fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers,
            })
          )
          .catch(() => {});
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Não foi possível eliminar o anúncio.' };
    }
  };

  return (
    <div id="admin-announcements-page" className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
      <AdminDemandsTab
        demands={demands}
        schools={schools}
        isLoading={isLoading}
        issuedBy={actor.name}
        onCreateDemand={handleCreateDemand}
        onUpdateDemandStatus={handleUpdateDemandStatus}
        onDeleteDemand={handleDeleteDemand}
        canManageNotices={canManageNotices}
        cargoLabel={noticeCargoLabel}
      />
    </div>
  );
};
