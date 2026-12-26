import React, { useState } from 'react';
import {
  QUESSUA_ZONES_PATHS,
  QUESSUA_DASHED_LINES,
  QUESSUA_OUTER_PERIMETER,
} from '../../../data/quessuaMapPaths';

interface ZoneSummaryData {
  schoolsCount: number;
  performanceRate?: number;
  directorsCount?: number;
  attendanceRate?: number;
  teachersCount?: number;
  studentsWithDocs?: number;
}

interface QuessuaMunicipalitiesMapProps {
  selectedMunicipality: string;
  onSelectMunicipality: (zone: string) => void;
  municipalitiesSummary?: Record<string, ZoneSummaryData>;
  schoolsPerZone?: Record<string, number>;
  highlightedZones?: Set<string> | string[];
}

export const QuessuaMunicipalitiesMap: React.FC<QuessuaMunicipalitiesMapProps> = ({
  selectedMunicipality,
  onSelectMunicipality,
  municipalitiesSummary,
  schoolsPerZone,
  highlightedZones,
}) => {
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);

  const zones = QUESSUA_ZONES_PATHS;
  const dashedDividingLines = QUESSUA_DASHED_LINES;

  const isZoneHighlighted = (zoneName: string) => {
    if (!highlightedZones) return true;
    if (highlightedZones instanceof Set) {
      if (highlightedZones.size === 0) return true;
      return highlightedZones.has(zoneName);
    }
    if (Array.isArray(highlightedZones)) {
      if (highlightedZones.length === 0) return true;
      return highlightedZones.includes(zoneName);
    }
    return true;
  };

  const getZoneCount = (zoneName: string): number | undefined => {
    if (schoolsPerZone && typeof schoolsPerZone[zoneName] === 'number') {
      return schoolsPerZone[zoneName];
    }
    if (municipalitiesSummary && municipalitiesSummary[zoneName]) {
      return municipalitiesSummary[zoneName].schoolsCount;
    }
    return undefined;
  };

  const activeTooltipZone = hoveredZone
    ? zones.find((z) => z.name === hoveredZone) || null
    : null;
  const activeTooltipCount = hoveredZone ? getZoneCount(hoveredZone) : undefined;

  return (
    <div className="relative w-full flex items-center justify-center select-none bg-transparent">
      <div className="relative w-full max-w-[680px] aspect-[1000/490] flex items-center justify-center">
        <svg
          viewBox="0 0 1000 490"
          className="w-full h-full transition-all duration-300"
          style={{ overflow: 'visible' }}
        >
          <defs>
            <filter id="quessuaSelectedGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="6" stdDeviation="9" floodColor="#f75142" floodOpacity="0.22" />
            </filter>
            <filter id="quessuaHoverElevation" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#232529" floodOpacity="0.12" />
            </filter>
          </defs>

          {/* Outer Perimeter Underlay */}
          <path
            d={QUESSUA_OUTER_PERIMETER}
            fill="none"
            stroke="#E8E8ED"
            strokeWidth="4"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="pointer-events-none"
          />

          {/* Zone Polygon Paths & Permanent Readable Labels — strictly 8-token closed palette */}
          {zones.map((zone, idx) => {
            const isSelected = selectedMunicipality === zone.name;
            const isHovered = hoveredZone === zone.name;
            const highlighted = isZoneHighlighted(zone.name);
            const zoneCount = getZoneCount(zone.name);

            let fillColor = idx % 2 === 0 ? '#F2F2F7' : '#E8E8ED';
            let fillOpacity = 1;
            if (isSelected) {
              fillColor = '#f75142';
              fillOpacity = 1;
            } else if (isHovered) {
              fillColor = '#f75142';
              fillOpacity = 0.28;
            } else if (highlighted && highlightedZones && (
              (highlightedZones instanceof Set && highlightedZones.size > 0) ||
              (Array.isArray(highlightedZones) && highlightedZones.length > 0)
            )) {
              fillColor = '#f75142';
              fillOpacity = 0.14;
            }

            const badgeLabel =
              typeof zoneCount === 'number'
                ? `${zoneCount} ${zoneCount === 1 ? 'escola' : 'escolas'}`
                : null;
            const pillW = badgeLabel ? Math.max(70, badgeLabel.length * 7.2 + 18) : 0;

            return (
              <g
                key={zone.id}
                onClick={() => onSelectMunicipality(zone.name)}
                onMouseEnter={() => setHoveredZone(zone.name)}
                onMouseLeave={() => setHoveredZone(null)}
                className="cursor-pointer transition-all duration-200"
                opacity={highlighted ? 1 : 0.45}
                filter={isSelected ? 'url(#quessuaSelectedGlow)' : isHovered ? 'url(#quessuaHoverElevation)' : undefined}
              >
                <title>{zone.name}</title>
                <path
                  d={zone.path}
                  fill={fillColor}
                  fillOpacity={fillOpacity}
                  stroke="#FFFFFF"
                  strokeWidth={isSelected ? '2.8' : isHovered ? '2.2' : '1.6'}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="transition-all duration-200"
                />
                <g className="pointer-events-none select-none">
                  <text
                    x={zone.labelX}
                    y={badgeLabel ? zone.labelY - 4 : zone.labelY + 4}
                    textAnchor="middle"
                    fontSize="15.5"
                    fontWeight="700"
                    fill={isSelected ? '#FFFFFF' : '#232529'}
                    stroke={isSelected ? 'none' : '#FFFFFF'}
                    strokeWidth={isSelected ? 0 : 4}
                    paintOrder="stroke"
                    fontFamily="'Google Sans', ui-sans-serif, system-ui, sans-serif"
                  >
                    {zone.name}
                  </text>
                  {badgeLabel && (
                    <>
                      <rect
                        x={zone.labelX - pillW / 2}
                        y={zone.labelY + 6}
                        width={pillW}
                        height={21}
                        rx={10.5}
                        fill={isSelected ? 'rgba(255, 255, 255, 0.22)' : '#FFFFFF'}
                        stroke={isSelected ? 'rgba(255, 255, 255, 0.4)' : '#E8E8ED'}
                        strokeWidth={1}
                      />
                      <text
                        x={zone.labelX}
                        y={zone.labelY + 20}
                        textAnchor="middle"
                        fontSize="11.5"
                        fontWeight="600"
                        fill={isSelected ? '#FFFFFF' : '#383B42'}
                        fontFamily="'Google Sans', ui-sans-serif, system-ui, sans-serif"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {badgeLabel}
                      </text>
                    </>
                  )}
                </g>
              </g>
            );
          })}

          {/* Interior Dashed Boundaries */}
          {dashedDividingLines.map((dLine, idx) => (
            <path
              key={`dashed-${idx}`}
              d={dLine}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2"
              strokeDasharray="5,4"
              strokeLinecap="round"
              pointerEvents="none"
            />
          ))}

          {/* Outer Perimeter Crisp Border */}
          <path
            d={QUESSUA_OUTER_PERIMETER}
            fill="none"
            stroke="#6E6E73"
            strokeOpacity="0.35"
            strokeWidth="1.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            pointerEvents="none"
          />
        </svg>

        {/* Clean visual hover tooltip (clamped inside horizontal bounds for 340px screens) */}
        {activeTooltipZone && (
          <div
            className="pointer-events-none absolute px-3 py-1.5 rounded-full bg-white text-[#232529] shadow-[0_8px_24px_rgba(35,37,41,0.14)] ring-1 ring-[#E8E8ED] text-[12px] font-semibold whitespace-nowrap -translate-x-1/2 -translate-y-full transition-all duration-150 z-10"
            style={{
              left: `${Math.min(78, Math.max(22, (activeTooltipZone.labelX / 1000) * 100))}%`,
              top: `${Math.max(14, (activeTooltipZone.labelY / 490) * 100 - 4)}%`,
            }}
          >
            <span>{activeTooltipZone.name}</span>
            {typeof activeTooltipCount === 'number' && (
              <span className="ml-1.5 text-[#6E6E73] font-medium tabular-nums">
                {activeTooltipCount} {activeTooltipCount === 1 ? 'escola' : 'escolas'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const LuandaMunicipalitiesMap = QuessuaMunicipalitiesMap;
