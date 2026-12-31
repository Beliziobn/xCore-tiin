import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DemandAudience, DemandEditalItem, DemandKind, DemandPriority, DemandStatus } from '../../../types/admin';
import { AdminDemandsTab } from '../../admin/AdminPeopleAndDemandsTabs';
import { buildDemandsAuthHeaders } from '../../admin/adminUi';
import type { UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import {
  fetchDemandsWithShield,
  getCachedDemandsList,
  invalidateDemandsCache,
  setCachedDemandsList,
} from '../../../utils/dbCommunicationShield';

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
  const noticeCargoLabel = currentUser ? (currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel) : undefined;
  const demandsScopeKey = useMemo(
    () => `admin:${(currentUserEmail || 'anon').toLowerCase()}:${currentUserRole}`,
    [currentUserEmail, currentUserRole]
  );
  const initialDemandsCache = useMemo(
    () => getCachedDemandsList<DemandEditalItem>(demandsScopeKey),
    [demandsScopeKey]
  );
  const [demands, setDemands] = useState<DemandEditalItem[]>(() =>
    initialDemandsCache.hit ? initialDemandsCache.items : []
  );
  const [fallbackSchools, setFallbackSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoading, setIsLoading] = useState(() => !initialDemandsCache.hit);

  useEffect(() => {
    if (Array.isArray(availableSchools) && availableSchools.length > 0) return;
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

  const getHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../../firebase');
      if (auth?.currentUser && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        token = await auth.currentUser.getIdToken();
      }
    } catch {
      // fallback dev headers when auth is unavailable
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

  const fetchDemands = useCallback(async (force: boolean = false) => {
    const cached = getCachedDemandsList<DemandEditalItem>(demandsScopeKey);
    if (cached.hit && cached.items.length > 0) {
      setDemands(cached.items);
      setIsLoading(false);
      if (!force && cached.fresh) return;
    } else {
      setIsLoading(true);
    }
    try {
      const items = await fetchDemandsWithShield<DemandEditalItem>(
        demandsScopeKey,
        async () => {
          const headers = await getHeaders();
          const resp = await fetch('/api/demands', { headers });
          if (!resp.ok) return null;
          const data = await resp.json();
          return Array.isArray(data?.items) ? data.items : null;
        },
        { force }
      );
      if (Array.isArray(items)) {
        setDemands(items);
      }
    } catch {
      // keep existing state on transient offline error
    } finally {
      setIsLoading(false);
    }
  }, [demandsScopeKey, getHeaders]);

  useEffect(() => {
    void fetchDemands(false);
  }, [fetchDemands]);

  const handleCreateDemand = async (payload: {
    kind: DemandKind;
    title: string;
    description: string;
    priority: DemandPriority;
    targetSchoolIds: string[];
    targetSchoolNames: string[];
    targetAudiences: DemandAudience[];
    dueDate?: string;
    issuedBy?: string;
  }) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para publicar comunicados ou editais.' };
    }
    try {
      const headers = await getHeaders();
      const resp = await fetch('/api/admin/demands', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        return { ok: false, error: data?.error || 'Não foi possível publicar o anúncio.' };
      }
      setDemands((prev) => {
        const next = [data.item, ...prev];
        invalidateDemandsCache();
        setCachedDemandsList(demandsScopeKey, next);
        return next;
      });
      showToast?.(`Publicado ${data.item.referenceCode}`);
      return { ok: true, item: data.item };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao publicar o anúncio.' };
    }
  };

  const handleUpdateDemandStatus = async (id: string, status: DemandStatus) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para alterar comunicados ou editais.' };
    }
    try {
      const headers = await getHeaders();
      const resp = await fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        return { ok: false, error: data?.error || 'Não foi possível actualizar o estado.' };
      }
      setDemands((prev) => {
        const next = prev.map((item) => (item.id === id ? data.item : item));
        invalidateDemandsCache();
        setCachedDemandsList(demandsScopeKey, next);
        return next;
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao actualizar o estado.' };
    }
  };

  const handleDeleteDemand = async (id: string) => {
    if (!canManageNotices) {
      return { ok: false, error: 'O seu cargo não tem permissão para eliminar comunicados ou editais.' };
    }
    try {
      const headers = await getHeaders();
      const resp = await fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { ok: false, error: data?.error || 'Não foi possível eliminar o anúncio.' };
      }
      setDemands((prev) => {
        const next = prev.filter((item) => item.id !== id);
        invalidateDemandsCache();
        setCachedDemandsList(demandsScopeKey, next);
        return next;
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao eliminar o anúncio.' };
    }
  };

  return (
    <div id="admin-announcements-page" className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
      <AdminDemandsTab
        demands={demands}
        schools={schools}
        isLoading={isLoading}
        issuedBy={currentUserName || currentUserEmail || 'Dr. Manuel Augusto Quissanga'}
        onCreateDemand={handleCreateDemand}
        onUpdateDemandStatus={handleUpdateDemandStatus}
        onDeleteDemand={handleDeleteDemand}
        canManageNotices={canManageNotices}
        cargoLabel={noticeCargoLabel}
      />
    </div>
  );
};
