import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  Route,
  Compass,
  Building2,
  Phone,
  Car,
  Bus,
  Footprints,
  ExternalLink,
  Search,
  Layers,
  Info
} from 'lucide-react';
import type { AdminSchool } from '../../types';
import { initialAdminSchools } from '../../data/adminData';

export interface SchoolLocation {
  id: string;
  name: string;
  code: string;
  province: string;
  municipality: string;
  neighborhood: string;
  address: string;
  coordinates: {
    lat: number;
    lng: number;
  };
  level: string;
  studentCount: number;
  teacherCount: number;
  contactPhone: string;
  contactEmail: string;
  directorName: string;
  courses: string[];
  status: 'active' | 'certified' | 'pilot';
}

export interface OriginPreset {
  id: string;
  name: string;
  coords: { lat: number; lng: number };
  description: string;
}

export const ORIGIN_PRESETS: OriginPreset[] = [
  {
    id: 'sede-dme-quessua',
    name: 'Direção Municipal da Educação de Quêssua (Sede)',
    coords: { lat: -9.47214, lng: 16.48391 },
    description: 'Sede da DME de Quêssua, Província de Malanje'
  },
  {
    id: 'centro-malanje',
    name: 'Centro da Cidade de Malanje (Largo da Liberdade)',
    coords: { lat: -9.5432, lng: 16.3456 },
    description: 'Praça Central de Malanje'
  },
  {
    id: 'aeroporto-malanje',
    name: 'Aeroporto de Malanje',
    coords: { lat: -9.5251, lng: 16.3124 },
    description: 'Estrada Nacional EN-230, Malanje'
  },
  {
    id: 'aeroporto-luanda',
    name: 'Aeroporto Internacional 4 de Fevereiro (Luanda)',
    coords: { lat: -8.8583, lng: 13.2312 },
    description: 'Avenida Deolinda Rodrigues, Luanda'
  }
];

export interface RouteCalculationResult {
  distanceKm: number;
  durationMinutes: number;
  durationFormatted: string;
  steps: {
    instruction: string;
    distance: string;
    road: string;
  }[];
  fuelEstimateLiters: number;
  googleMapsUrl: string;
  source: 'google-routes' | 'haversine-estimate';
}

const QUESSUA_DEFAULT_COORDS = { lat: -9.47214, lng: 16.48391 };

function parseCoordinate(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(',', '.');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed !== 0) return parsed;
  }
  return null;
}

function buildSchoolLocations(schools: AdminSchool[]): SchoolLocation[] {
  const sourceList = Array.isArray(schools) && schools.length > 0 ? schools : initialAdminSchools;
  const seenCoordKeys: Record<string, number> = {};

  return sourceList.map((school, index) => {
    const reg = school.registrationData;
    const rawLat = parseCoordinate(reg?.coordenadas?.latitude);
    const rawLng = parseCoordinate(reg?.coordenadas?.longitude);

    let lat = rawLat ?? QUESSUA_DEFAULT_COORDS.lat;
    let lng = rawLng ?? QUESSUA_DEFAULT_COORDS.lng;

    // If multiple registered schools share identical municipal center coordinates,
    // apply a small deterministic radial offset (~180m-900m) so every school pin is individually clickable.
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const collisionIndex = seenCoordKeys[key] || 0;
    seenCoordKeys[key] = collisionIndex + 1;
    if (collisionIndex > 0) {
      const angle = collisionIndex * 2.399963229728653; // Golden angle in radians
      const radius = 0.0018 * Math.sqrt(collisionIndex);
      lat = Number((lat + Math.cos(angle) * radius).toFixed(6));
      lng = Number((lng + Math.sin(angle) * radius).toFixed(6));
    }

    const province = reg?.endereco?.provincia || 'Malanje';
    const municipality = reg?.endereco?.municipio || 'Quêssua';
    const neighborhood = reg?.endereco?.bairro || reg?.endereco?.comuna || 'Quêssua Sede';
    const address =
      [reg?.endereco?.rua, reg?.endereco?.bairro, reg?.endereco?.comuna].filter(Boolean).join(', ') ||
      school.location ||
      `${neighborhood}, Município de ${municipality}, ${province}`;

    const studentCount = Math.max(
      0,
      Number(school.declaredStudentsCount ?? school.studentsCount ?? (school.studentsWithDocs || 0) + (school.studentsWithoutDocs || 0))
    );
    const teacherCount = Math.max(0, Number(school.teachersCount ?? 0));

    const courses: string[] = [];
    if (reg?.oferta) {
      const o = reg.oferta;
      if (o.preEscolar?.activo) courses.push('Pré-Escolar / Iniciação');
      if (o.primario?.activo) courses.push('Ensino Primário (1ª–6ª Classe)');
      if (o.secundario?.ciclo1Geral) courses.push('Iº Ciclo do Secundário (7ª–9ª Classe)');
      if (o.secundario?.ciclo2Geral) courses.push('IIº Ciclo / Puniv (10ª–12ª Classe)');
      if (o.secundario?.ciclo1TecnicoProfissional || o.secundario?.ciclo2TecnicoProfissional) {
        courses.push('Ensino Técnico-Profissional');
      }
      if (o.secundario?.ciclo1AdultosEJA || o.primario?.adultosModulos) {
        courses.push('Alfabetização e EJA');
      }
      if (o.ensinoEspecial?.activo) courses.push('Ensino Especial');
    }
    if (courses.length === 0) {
      courses.push(school.category || 'Ensino Geral');
    }

    return {
      id: school.id || `school-${index + 1}`,
      name: school.name,
      code: school.codigoSIGE || reg?.codigoSIGE || `MLJ-QSS-${String(index + 1).padStart(3, '0')}`,
      province,
      municipality,
      neighborhood,
      address,
      coordinates: { lat, lng },
      level: school.category || courses[0] || 'Ensino Geral',
      studentCount,
      teacherCount,
      contactPhone: school.phone || reg?.contactoTelefonico || reg?.director?.contacto || 'Não registado',
      contactEmail: school.email || reg?.emailDireccao || reg?.director?.email || 'dmedoquessua@gmail.com',
      directorName: school.directorName || reg?.director?.nome || 'Direção em exercício',
      courses,
      status: reg?.situacao?.emPlenoFuncionamento === false ? 'active' : 'certified'
    };
  });
}

export const ANGOLA_SCHOOLS: SchoolLocation[] = buildSchoolLocations(initialAdminSchools);

function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1.25 * 10) / 10;
}

function formatDurationMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)} min`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

interface LiveRouteMetrics {
  distanceKm: number;
  durationMinutes: number;
}

/**
 * Handles smooth camera panning to the selected school and modern Routes API (Route.computeRoutes)
 * polyline rendering inside <GoogleMap> with strict loop & Demo Key quota guards.
 */
const MapCameraAndRoutesController: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: 'driving' | 'transit' | 'walking';
  onLiveRouteComputed: (metrics: LiveRouteMetrics | null) => void;
}> = ({ originLat, originLng, destLat, destLng, travelMode, onLiveRouteComputed }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<any> } | null>(null);

  // Smoothly pan to destination whenever user picks a different school without locking manual drag
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: destLat, lng: destLng });
  }, [map, destLat, destLng]);

  useEffect(() => {
    if (!map || !routesLib) return;
    const RouteClass = (routesLib as any).Route;
    if (!RouteClass || typeof RouteClass.computeRoutes !== 'function') return;

    const apiTravelMode =
      travelMode === 'walking' ? 'WALKING' : travelMode === 'transit' ? 'TRANSIT' : 'DRIVING';
    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(5)},${destLng.toFixed(5)}:${apiTravelMode}`;

    // Skip if same coordinates or already computed/failed for this exact key
    if (
      (Math.abs(originLat - destLat) < 0.0001 && Math.abs(originLng - destLng) < 0.0001) ||
      lastFetchedKeyRef.current === requestKey
    ) {
      return;
    }

    let cancelled = false;

    const clearPolylines = () => {
      polylinesRef.current.forEach((p) => {
        try {
          p.setMap(null);
        } catch {
          // ignore
        }
      });
      polylinesRef.current = [];
    };

    const run = async () => {
      try {
        let promise: Promise<any>;
        if (inFlightRef.current?.key === requestKey) {
          promise = inFlightRef.current.promise;
        } else {
          // Modern Maps JS SDK Routes API (never uses deprecated DirectionsService or blocked CORS fetch)
          promise = RouteClass.computeRoutes({
            origin: { lat: originLat, lng: originLng },
            destination: { lat: destLat, lng: destLng },
            travelMode: apiTravelMode,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport']
          });
          inFlightRef.current = { key: requestKey, promise };
        }

        const result = await promise;
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;

        const route = result?.routes?.[0];
        clearPolylines();

        if (!route) {
          onLiveRouteComputed(null);
          return;
        }

        if (typeof route.createPolylines === 'function') {
          const created: google.maps.Polyline[] = route.createPolylines({
            polylineOptions: {
              strokeColor: '#E05A4F',
              strokeOpacity: 0.9,
              strokeWeight: 5
            }
          });
          created.forEach((poly) => poly.setMap(map));
          polylinesRef.current = created;
        }

        if (typeof route.distanceMeters === 'number' && typeof route.durationMillis === 'number') {
          onLiveRouteComputed({
            distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
            durationMinutes: Math.max(1, Math.round(route.durationMillis / 60000))
          });
        } else {
          onLiveRouteComputed(null);
        }
      } catch (err: any) {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        clearPolylines();
        onLiveRouteComputed(null);

        const msg = String(err?.message || err || '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('QuotaExceeded') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    };

    run();

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originLat, originLng, destLat, destLng, travelMode, onLiveRouteComputed]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => {
        try {
          p.setMap(null);
        } catch {
          // ignore
        }
      });
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface MapsRoutesPageProps {
  onNavigateHome: () => void;
  onNavigateFAQ?: () => void;
  onNavigateCases?: () => void;
  onNavigateMeetings?: () => void;
  schools?: AdminSchool[];
}

export const MapsRoutesPage: React.FC<MapsRoutesPageProps> = ({
  onNavigateHome,
  onNavigateFAQ,
  onNavigateCases,
  schools
}) => {
  const schoolLocations = useMemo(
    () => buildSchoolLocations(schools && schools.length > 0 ? schools : initialAdminSchools),
    [schools]
  );

  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(() => schoolLocations[0]?.id || '');
  const [selectedOriginId, setSelectedOriginId] = useState<string>('sede-dme-quessua');
  const [travelMode, setTravelMode] = useState<'driving' | 'transit' | 'walking'>('driving');
  const [selectedNeighborhoodFilter, setSelectedNeighborhoodFilter] = useState<string>('all');
  const [searchSchoolQuery, setSearchSchoolQuery] = useState('');
  const [infoWindowOpen, setInfoWindowOpen] = useState(false);
  const [customOriginCoords, setCustomOriginCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [customOriginLabel, setCustomOriginLabel] = useState<string | null>(null);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [liveRouteMetrics, setLiveRouteMetrics] = useState<LiveRouteMetrics | null>(null);

  const mapsApiKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || '';

  const selectedSchool = useMemo<SchoolLocation>(() => {
    return (
      schoolLocations.find((s) => s.id === selectedSchoolId) ||
      schoolLocations[0] || {
        id: 'dme-quessua',
        name: 'Direção Municipal da Educação de Quêssua',
        code: 'MLJ-QSS-000',
        province: 'Malanje',
        municipality: 'Quêssua',
        neighborhood: 'Quêssua Sede',
        address: 'Sede Municipal de Quêssua, Malanje',
        coordinates: QUESSUA_DEFAULT_COORDS,
        level: 'Administração Municipal',
        studentCount: 0,
        teacherCount: 0,
        contactPhone: 'Não registado',
        contactEmail: 'dmedoquessua@gmail.com',
        directorName: 'Direção Municipal da Educação',
        courses: ['Rede Escolar de Quêssua'],
        status: 'certified'
      }
    );
  }, [schoolLocations, selectedSchoolId]);

  const neighborhoodOptions = useMemo(() => {
    const unique: Record<string, true> = {};
    schoolLocations.forEach((s) => {
      if (s.neighborhood) unique[s.neighborhood] = true;
    });
    return Object.keys(unique).sort((a, b) => a.localeCompare(b));
  }, [schoolLocations]);

  const filteredSchools = useMemo(() => {
    const q = searchSchoolQuery.trim().toLowerCase();
    return schoolLocations.filter((school) => {
      const matchNeighborhood =
        selectedNeighborhoodFilter === 'all' ||
        school.neighborhood.toLowerCase() === selectedNeighborhoodFilter.toLowerCase();
      const matchSearch =
        !q ||
        school.name.toLowerCase().includes(q) ||
        school.neighborhood.toLowerCase().includes(q) ||
        school.municipality.toLowerCase().includes(q) ||
        school.code.toLowerCase().includes(q) ||
        school.directorName.toLowerCase().includes(q);
      return matchNeighborhood && matchSearch;
    });
  }, [schoolLocations, selectedNeighborhoodFilter, searchSchoolQuery]);

  const currentOrigin = useMemo(() => {
    if (customOriginCoords && customOriginLabel) {
      return {
        name: customOriginLabel,
        coords: customOriginCoords,
        description: 'Coordenadas obtidas via GPS do dispositivo'
      };
    }
    return ORIGIN_PRESETS.find((p) => p.id === selectedOriginId) || ORIGIN_PRESETS[0];
  }, [selectedOriginId, customOriginCoords, customOriginLabel]);

  // Reset live route metrics whenever origin/destination/mode changes
  useEffect(() => {
    setLiveRouteMetrics(null);
  }, [currentOrigin.coords.lat, currentOrigin.coords.lng, selectedSchool.coordinates.lat, selectedSchool.coordinates.lng, travelMode]);

  const calculatedRoute = useMemo<RouteCalculationResult>(() => {
    const originCoords = currentOrigin.coords;
    const destCoords = selectedSchool.coordinates;

    const fallbackKm = calculateDistanceKm(
      originCoords.lat,
      originCoords.lng,
      destCoords.lat,
      destCoords.lng
    );

    const km = liveRouteMetrics ? liveRouteMetrics.distanceKm : fallbackKm;
    const speedKmh = travelMode === 'transit' ? 45 : travelMode === 'walking' ? 4.8 : 65;
    const totalMinutes = liveRouteMetrics
      ? liveRouteMetrics.durationMinutes
      : Math.max(1, Math.round((km / speedKmh) * 60));

    const durationFormatted = formatDurationMinutes(totalMinutes);

    const steps =
      km < 25
        ? [
            {
              instruction: `Partir de ${currentOrigin.name} em direção ao eixo municipal de Quêssua`,
              distance: `${Math.round(km * 0.25 * 10) / 10} km`,
              road: 'Via Municipal de Acesso'
            },
            {
              instruction: `Seguir em direção a ${selectedSchool.neighborhood}`,
              distance: `${Math.round(km * 0.55 * 10) / 10} km`,
              road: 'Estrada Local / Ligação Escolar'
            },
            {
              instruction: `Chegada à instituição ${selectedSchool.name}`,
              distance: `${Math.round(km * 0.2 * 10) / 10} km`,
              road: selectedSchool.address
            }
          ]
        : [
            {
              instruction: `Partida de ${currentOrigin.name} em direção ao corredor rodoviário`,
              distance: '8.5 km',
              road: 'Saída Rodoviária'
            },
            {
              instruction: `Seguir pela Estrada Nacional EN-230 em direção ao Município de ${selectedSchool.municipality}`,
              distance: `${Math.max(5, Math.round((km - 15) * 10) / 10)} km`,
              road: 'Estrada Nacional EN-230'
            },
            {
              instruction: `Aproximação a ${selectedSchool.neighborhood} e acesso à escola ${selectedSchool.name}`,
              distance: '6.5 km',
              road: selectedSchool.address
            }
          ];

    const fuelLiters =
      travelMode === 'walking' ? 0 : Math.round(km * (travelMode === 'transit' ? 0.22 : 0.09) * 10) / 10;
    const modeParam = travelMode === 'transit' ? 'transit' : travelMode === 'walking' ? 'walking' : 'driving';
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${originCoords.lat},${originCoords.lng}&destination=${destCoords.lat},${destCoords.lng}&travelmode=${modeParam}`;

    return {
      distanceKm: km,
      durationMinutes: totalMinutes,
      durationFormatted,
      steps,
      fuelEstimateLiters: fuelLiters,
      googleMapsUrl,
      source: liveRouteMetrics ? 'google-routes' : 'haversine-estimate'
    };
  }, [currentOrigin, selectedSchool, travelMode, liveRouteMetrics]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocalização não suportada no seu navegador.');
      return;
    }
    setIsLocatingUser(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocatingUser(false);
        const { latitude, longitude } = position.coords;
        setCustomOriginCoords({ lat: latitude, lng: longitude });
        setCustomOriginLabel('A Minha Localização GPS Actual');
      },
      () => {
        setIsLocatingUser(false);
        setLocationError('Não foi possível obter o sinal de GPS. A usar os pontos de partida de referência.');
      },
      { timeout: 8000 }
    );
  };

  const handleSelectPresetOrigin = (originId: string) => {
    setSelectedOriginId(originId);
    setCustomOriginCoords(null);
    setCustomOriginLabel(null);
    setLocationError(null);
  };

  return (
    <div id="maps-routes-page" className="min-h-screen bg-[#FFFFFF] text-[#1F1F1F] pb-24 md:pb-20 pt-6 sm:pt-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] text-[11px] font-semibold">
                <MapPin className="w-3.5 h-3.5" />
                Rede Escolar de Quêssua
              </span>
              <span className="text-xs text-[#5F6368]">
                Mapeamento oficial da Direcção Municipal da Educação, Malanje
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1F1F1F] tracking-tight mt-1">
              Mapa de Escolas & Planeador de Rotas
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-[#1F1F1F] ring-1 ring-[#E1E3E8] text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-[#E05A4F]"></span>
              <span>{schoolLocations.length} Escolas Oficiais</span>
            </span>
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column */}
          <div className="lg:col-span-5 space-y-6">
            {/* Route Planner */}
            <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-6">
              <div className="flex flex-col gap-3 mb-4 pb-3 border-b border-[#E1E3E8]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
                    <Navigation className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#1F1F1F]">Planeador de Rota Pedagógica</h2>
                    <p className="text-[12px] text-[#5F6368]">
                      {calculatedRoute.source === 'google-routes'
                        ? 'Rota calculada via Google Maps Routes API'
                        : 'Estimativa rodoviária até à escola seleccionada'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setTravelMode('driving')}
                    title="Viatura / Carro"
                    className={`min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      travelMode === 'driving'
                        ? 'bg-[#FDECEB] text-[#C94237] border border-[#E05A4F]/30'
                        : 'bg-[#F3F5F8] text-[#5F6368] hover:text-[#1F1F1F] border border-transparent'
                    }`}
                  >
                    <Car className="w-4 h-4" />
                    <span>Viatura</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('transit')}
                    title="Transporte escolar"
                    className={`min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      travelMode === 'transit'
                        ? 'bg-[#FDECEB] text-[#C94237] border border-[#E05A4F]/30'
                        : 'bg-[#F3F5F8] text-[#5F6368] hover:text-[#1F1F1F] border border-transparent'
                    }`}
                  >
                    <Bus className="w-4 h-4" />
                    <span>Transporte</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('walking')}
                    title="A Pé"
                    className={`min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      travelMode === 'walking'
                        ? 'bg-[#FDECEB] text-[#C94237] border border-[#E05A4F]/30'
                        : 'bg-[#F3F5F8] text-[#5F6368] hover:text-[#1F1F1F] border border-transparent'
                    }`}
                  >
                    <Footprints className="w-4 h-4" />
                    <span>A Pé</span>
                  </button>
                </div>
              </div>

              {/* Origin */}
              <div className="space-y-2 mb-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#1F1F1F] flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-[#1F1F1F] text-white text-[11px] flex items-center justify-center font-bold">
                      A
                    </span>
                    <span>Ponto de Partida (Origem):</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleUseMyLocation}
                    disabled={isLocatingUser}
                    className="text-[11px] font-semibold text-[#E05A4F] hover:brightness-95 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>{isLocatingUser ? 'A detetar...' : 'Usar GPS Actual'}</span>
                  </button>
                </div>

                {customOriginLabel ? (
                  <div className="flex items-center justify-between p-3 rounded-[14px] bg-[#E05A4F]/8 text-xs">
                    <span className="font-semibold text-[#1F1F1F] flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#E05A4F]" />
                      {customOriginLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSelectPresetOrigin('sede-dme-quessua')}
                      className="text-[11px] text-[#E05A4F] font-semibold hover:underline cursor-pointer"
                    >
                      Alterar
                    </button>
                  </div>
                ) : (
                  <select
                    value={selectedOriginId}
                    onChange={(e) => handleSelectPresetOrigin(e.target.value)}
                    className="w-full text-xs font-medium bg-[#F3F5F8] border-0 rounded-[14px] px-3.5 py-2.5 text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                  >
                    {ORIGIN_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                )}
                {locationError && (
                  <p className="text-[11px] text-[#E05A4F] font-medium">{locationError}</p>
                )}
              </div>

              {/* Destination */}
              <div className="space-y-2 mb-4">
                <label className="text-xs font-semibold text-[#1F1F1F] flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#E05A4F] text-white text-[11px] flex items-center justify-center font-bold">
                    B
                  </span>
                  <span>Escola de Destino:</span>
                </label>
                <div className="p-3.5 rounded-[20px] bg-[#F3F5F8]">
                  <div className="text-xs font-bold text-[#1F1F1F]">{selectedSchool.name}</div>
                  <div className="text-[11px] text-[#5F6368] mt-0.5">{selectedSchool.address}</div>
                  <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#1F1F1F] font-semibold">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#F3F5F8]">{selectedSchool.municipality}</span>
                    <span className="font-mono">SIGE: {selectedSchool.code}</span>
                  </div>
                </div>
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 mb-4">
                <div className="rounded-[18px] sm:rounded-[20px] bg-[#F3F5F8] p-2 sm:p-3 text-center min-w-0">
                  <div className="text-[11px] font-medium text-[#5F6368] truncate">Distância</div>
                  <div className="text-[13px] sm:text-lg font-bold text-[#1F1F1F] tabular-nums truncate">{calculatedRoute.distanceKm} km</div>
                </div>
                <div className="rounded-[18px] sm:rounded-[20px] bg-[#F3F5F8] p-2 sm:p-3 text-center min-w-0">
                  <div className="text-[11px] font-medium text-[#5F6368] truncate">Tempo Est.</div>
                  <div className="text-[13px] sm:text-lg font-bold text-[#E05A4F] tabular-nums truncate">
                    {calculatedRoute.durationFormatted}
                  </div>
                </div>
                <div className="rounded-[18px] sm:rounded-[20px] bg-[#F3F5F8] p-2 sm:p-3 text-center min-w-0">
                  <div className="text-[11px] font-medium text-[#5F6368] truncate">
                    {travelMode === 'walking' ? 'Passos' : 'Combustível'}
                  </div>
                  <div className="text-[13px] sm:text-lg font-bold text-[#1F1F1F] tabular-nums truncate">
                    {travelMode === 'walking'
                      ? `${Math.round(calculatedRoute.distanceKm * 1320).toLocaleString()} p`
                      : `${calculatedRoute.fuelEstimateLiters} L`}
                  </div>
                </div>
              </div>

              {/* Steps */}
              <div className="space-y-2 mb-4">
                <div className="text-[11px] font-semibold text-[#5F6368] flex items-center gap-1.5">
                  <Route className="w-3.5 h-3.5 text-[#E05A4F]" />
                  <span>Itinerário de Acesso</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs text-[#1F1F1F] divide-y divide-[#E1E3E8]">
                  {calculatedRoute.steps.map((step, sIdx) => (
                    <div key={sIdx} className="pt-2 pb-1 flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-[11px] font-bold shrink-0 flex items-center justify-center mt-0.5 tabular-nums">
                        {sIdx + 1}
                      </span>
                      <div className="flex-1">
                        <p className="font-semibold text-[#1F1F1F]">{step.instruction}</p>
                        <p className="text-[11px] text-[#5F6368] flex items-center gap-2 mt-0.5">
                          <span>Via: {step.road}</span> <span className="font-medium text-[#1F1F1F]">{step.distance}</span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <a
                href={calculatedRoute.googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] py-2.5 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <span>Navegar no Google Maps GPS</span>
                <ExternalLink className="w-3.5 h-3.5 text-white" />
              </a>
            </div>

            {/* Directory List */}
            <div className="bg-white rounded-[28px] border border-[#E1E3E8] p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#1F1F1F] flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#E05A4F]" />
                  <span>Escolas Oficiais ({filteredSchools.length})</span>
                </h3>

                <select
                  value={selectedNeighborhoodFilter}
                  onChange={(e) => setSelectedNeighborhoodFilter(e.target.value)}
                  className="text-xs bg-[#F3F5F8] border-0 rounded-full px-3 py-1.5 text-[#1F1F1F] font-semibold focus:outline-none max-w-[165px]"
                >
                  <option value="all">Todas as Localidades</option>
                  {neighborhoodOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative mb-3">
                <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchSchoolQuery}
                  onChange={(e) => setSearchSchoolQuery(e.target.value)}
                  placeholder="Filtrar por escola, código SIGE ou director..."
                  className="w-full min-h-[48px] h-12 pl-10 pr-4 rounded-full border border-[#E1E3E8] text-[16px] bg-[#F3F5F8] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-[#E05A4F] focus:bg-white transition-colors"
                />
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {filteredSchools.map((school) => {
                  const isSelected = selectedSchool.id === school.id;
                  return (
                    <div
                      key={school.id}
                      onClick={() => {
                        setSelectedSchoolId(school.id);
                        setInfoWindowOpen(true);
                      }}
                      className={`p-3 rounded-[18px] text-xs transition-all cursor-pointer flex items-start justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#E05A4F]/8 ring-1 ring-[#E05A4F]/35'
                          : 'bg-[#F3F5F8] hover:bg-[#F3F5F8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#1F1F1F] truncate">{school.name}</div>
                        <div className="text-[11px] text-[#5F6368] truncate">
                          {school.neighborhood}, {school.municipality}
                        </div>
                        <div className="text-[11px] text-[#5F6368] mt-1 flex items-center gap-1.5">
                          <span className="font-mono bg-white px-2 py-0.5 rounded-full font-semibold text-[#1F1F1F]">
                            {school.code}
                          </span>
                          <span className="truncate">{school.directorName}</span>
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-end">
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-white text-[#1F1F1F] tabular-nums">
                          {school.studentCount > 0 ? `${school.studentCount.toLocaleString()} Alunos` : `${school.teacherCount} Doc.`}
                        </span>
                        {isSelected && (
                          <span className="text-[11px] font-semibold text-[#E05A4F] mt-2">
                            Destino Activo &rarr;
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Real Google Maps Display */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white rounded-[28px] border border-[#E1E3E8] overflow-hidden">
              <div className="p-4 sm:p-5 bg-[#F3F5F8] text-[#1F1F1F] border-b border-[#E1E3E8] flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-[#E05A4F] flex items-center justify-center text-white">
                    <Layers className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold leading-tight text-[#1F1F1F]">Visualização Geográfica Escolar</h2>
                    <p className="text-[11px] text-[#5F6368]">
                      Município de Quêssua, Província de Malanje, Google Maps Platform
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (schoolLocations[0]) {
                        setSelectedSchoolId(schoolLocations[0].id);
                        setInfoWindowOpen(true);
                      }
                    }}
                    className="px-4 py-1.5 rounded-full bg-white hover:bg-[#F3F5F8] text-[11px] font-semibold transition-colors cursor-pointer text-[#1F1F1F] ring-1 ring-[#E1E3E8]"
                  >
                    Focar Quêssua Sede
                  </button>
                </div>
              </div>

              {/* Map Viewport */}
              <div className="relative w-full h-[520px] bg-[#F3F5F8] overflow-hidden">
                {mapsApiKey ? (
                  <APIProvider apiKey={mapsApiKey} libraries={['routes', 'places']} language="pt" region="AO">
                    <GoogleMap
                      mapId="DEMO_MAP_ID"
                      className="w-full h-full"
                      defaultCenter={selectedSchool.coordinates}
                      defaultZoom={13}
                      gestureHandling="greedy"
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    >
                      <MapCameraAndRoutesController
                        originLat={currentOrigin.coords.lat}
                        originLng={currentOrigin.coords.lng}
                        destLat={selectedSchool.coordinates.lat}
                        destLng={selectedSchool.coordinates.lng}
                        travelMode={travelMode}
                        onLiveRouteComputed={setLiveRouteMetrics}
                      />

                      <AdvancedMarker
                        position={currentOrigin.coords}
                        title={`Origem: ${currentOrigin.name}`}
                      >
                        <Pin background="#1F1F1F" borderColor="#ffffff" glyphColor="#ffffff" />
                      </AdvancedMarker>

                      {filteredSchools.map((school) => {
                        const isSelected = selectedSchool.id === school.id;
                        return (
                          <AdvancedMarker
                            key={school.id}
                            position={school.coordinates}
                            title={school.name}
                            onClick={() => {
                              setSelectedSchoolId(school.id);
                              setInfoWindowOpen(true);
                            }}
                          >
                            <Pin
                              background={isSelected ? '#E05A4F' : '#1F1F1F'}
                              borderColor="#ffffff"
                              glyphColor="#ffffff"
                              scale={isSelected ? 1.2 : 0.95}
                            />
                          </AdvancedMarker>
                        );
                      })}

                      {infoWindowOpen && (
                        <InfoWindow
                          position={selectedSchool.coordinates}
                          onCloseClick={() => setInfoWindowOpen(false)}
                        >
                          <div className="p-2 max-w-xs text-[#1F1F1F]">
                            <h4 className="font-bold text-xs text-[#1F1F1F]">{selectedSchool.name}</h4>
                            <p className="text-[11px] text-[#5F6368]">{selectedSchool.address}</p>
                            <div className="mt-1 text-[11px] text-[#5F6368] font-medium">
                              Director(a): {selectedSchool.directorName}
                            </div>
                            <div className="mt-2 pt-2 border-t border-[#E1E3E8] flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#1F1F1F]">
                                {selectedSchool.studentCount.toLocaleString()} alunos, {selectedSchool.teacherCount} doc.
                              </span>
                              <a
                                href={calculatedRoute.googleMapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-bold text-[#E05A4F] underline"
                              >
                                Como Chegar &rarr;
                              </a>
                            </div>
                          </div>
                        </InfoWindow>
                      )}
                    </GoogleMap>
                  </APIProvider>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F3F5F8] text-[#1F1F1F]">
                    <MapPin className="w-9 h-9 text-[#E05A4F] mb-2.5" />
                    <h3 className="text-base font-bold mb-1">Mapa indisponível</h3>
                    <p className="text-xs text-[#5F6368] max-w-sm mb-4">
                      Abra a localização directamente no Google Maps.
                    </p>
                    <a
                      href={calculatedRoute.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#E05A4F] text-white font-semibold text-xs hover:brightness-95 transition-all"
                    >
                      <span>Abrir no Google Maps</span>
                      <ExternalLink className="w-3.5 h-3.5 text-white" />
                    </a>
                  </div>
                )}
              </div>

              {/* School Details Drawer */}
              <div className="p-5 sm:p-6 border-t border-[#E1E3E8] bg-white">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-xs font-bold font-mono">
                        {selectedSchool.code}
                      </span>
                      <span className="text-xs font-semibold text-[#1F1F1F] bg-[#F3F5F8] px-3 py-0.5 rounded-full ring-1 ring-[#E1E3E8]">
                        Escola Oficial Homologada
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[#1F1F1F] mt-1">{selectedSchool.name}</h3>
                    <p className="text-xs text-[#5F6368]">
                      {selectedSchool.address}, Coordenadas: {selectedSchool.coordinates.lat.toFixed(5)},{' '}
                      {selectedSchool.coordinates.lng.toFixed(5)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    {selectedSchool.contactPhone && selectedSchool.contactPhone !== 'Não registado' && (
                      <a
                        href={`tel:${selectedSchool.contactPhone.replace(/\s+/g, '')}`}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-xs font-semibold transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#E05A4F]" />
                        <span>{selectedSchool.contactPhone}</span>
                      </a>
                    )}
                    <a
                      href={calculatedRoute.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5 text-white" />
                      <span>Ver Rota GPS</span>
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E1E3E8] text-xs">
                  <div>
                    <span className="text-[#5F6368] text-[11px] block">Director(a) Geral:</span>
                    <span className="font-bold text-[#1F1F1F]">{selectedSchool.directorName}</span>
                  </div>
                  <div>
                    <span className="text-[#5F6368] text-[11px] block">Corpo Docente:</span>
                    <span className="font-bold text-[#1F1F1F]">{selectedSchool.teacherCount} Professores</span>
                  </div>
                  <div>
                    <span className="text-[#5F6368] text-[11px] block">Alunos Matriculados:</span>
                    <span className="font-bold text-[#1F1F1F]">{selectedSchool.studentCount.toLocaleString()} Alunos</span>
                  </div>
                  <div>
                    <span className="text-[#5F6368] text-[11px] block">Nível de Ensino:</span>
                    <span className="font-bold text-[#1F1F1F]">{selectedSchool.level}</span>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-[#E1E3E8]">
                  <span className="text-[11px] text-[#5F6368] font-semibold block mb-1.5">
                    Oferta Educativa & Níveis:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSchool.courses.map((course, cIdx) => (
                      <span
                        key={cIdx}
                        className="px-3 py-1 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-xs font-medium"
                      >
                        {course}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[28px] border border-[#E1E3E8] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-[#5F6368]">
                <Info className="w-4 h-4 text-[#E05A4F]" />
                <span>Dados geográficos sincronizados directamente com o registo oficial da rede escolar SIGRE.</span>
              </div>
              <div className="flex items-center gap-2">
                {onNavigateFAQ && (
                  <button
                    type="button"
                    onClick={onNavigateFAQ}
                    className="font-semibold text-[#1F1F1F] hover:text-[#E05A4F] underline cursor-pointer"
                  >
                    Consultar FAQ
                  </button>
                )}
                {onNavigateCases && (
                  <button
                    type="button"
                    onClick={onNavigateCases}
                    className="font-semibold text-[#1F1F1F] hover:text-[#E05A4F] underline cursor-pointer"
                  >
                    Ver Casos de Sucesso
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
