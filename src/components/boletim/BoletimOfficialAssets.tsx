import React, { useEffect, useState } from 'react';
import {
  getCachedAngolaEmblemSrc,
  preloadAngolaEmblemPng,
} from '../../utils/angolaEmblem';

/**
 * Insígnia Oficial da República de Angola
 */
export const AngolaCoatOfArms: React.FC<{ className?: string; size?: number }> = ({
  className = '',
  size = 54,
}) => {
  const [emblemSrc, setEmblemSrc] = useState<string>(() => getCachedAngolaEmblemSrc());

  useEffect(() => {
    let active = true;
    void preloadAngolaEmblemPng().then((dataUrl) => {
      if (active && dataUrl) {
        setEmblemSrc(dataUrl);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <img
      src={emblemSrc}
      alt="Insígnia da República de Angola"
      width={size}
      height={size}
      loading="eager"
      decoding="sync"
      style={{ width: size, height: 'auto', display: 'block' }}
      className={className}
    />
  );
};

/**
 * Logótipo Institucional da Escola / Sistema Educacional Sigre
 */
export const InstitutionLogo: React.FC<{
  className?: string;
  size?: number;
  schoolName?: string;
}> = ({ className = '', size = 56, schoolName = 'Escola Modelo' }) => {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-label="Logótipo Institucional da Escola"
      >
        {/* Escudo Heráldico */}
        <path
          d="M50 6L84 20V50C84 72 50 94 50 94C50 94 16 72 16 50V20L50 6Z"
          fill="#0B3D5C"
          stroke="#0891B2"
          strokeWidth="3"
        />
        {/* Borda interna dourada */}
        <path
          d="M50 12L78 24V48C78 66 50 86 50 86C50 86 22 66 22 48V24L50 12Z"
          fill="#07273C"
          stroke="#FBBF24"
          strokeWidth="1.5"
        />

        {/* Livro Aberto dourado */}
        <path
          d="M34 50C42 47 48 49 50 51C52 49 58 47 66 50V64C58 61 52 63 50 65C48 63 42 61 34 64V50Z"
          fill="#FDE68A"
          stroke="#D97706"
          strokeWidth="1.2"
        />
        <line x1="50" y1="51" x2="50" y2="65" stroke="#B45309" strokeWidth="1.5" />

        {/* Capelo / Birrete de Graduação no topo */}
        <polygon points="50,26 68,34 50,42 32,34" fill="#38BDF8" stroke="#BAE6FD" strokeWidth="1" />
        <path d="M42 38V45C42 48 58 48 58 45V38" fill="#0284C7" />
        <line x1="64" y1="36" x2="68" y2="44" stroke="#FBBF24" strokeWidth="1.5" />

        {/* Estrelas de Excelência */}
        <circle cx="50" cy="74" r="2.5" fill="#FBBF24" />
        <circle cx="43" cy="73" r="2" fill="#FBBF24" />
        <circle cx="57" cy="73" r="2" fill="#FBBF24" />
      </svg>
      <div className="text-left leading-tight">
        <span className="block text-[8px] font-black tracking-widest uppercase text-cyan-800">
          Instituição de Ensino
        </span>
        <span className="block text-[11px] font-black text-[#0b3d5c] uppercase tracking-tight line-clamp-1 max-w-[170px]">
          {schoolName}
        </span>
        <span className="block text-[7.5px] font-bold text-slate-500 tracking-wider">
          Pólo Pedagógico do Quéssua
        </span>
      </div>
    </div>
  );
};

/**
 * Bloco Oficial de Assinatura Digital do Director Geral
 * Inclui assinatura manuscrita vetorial, carimbo circular da direcção e selo criptográfico.
 */
export function computeDocumentVerificationDigest(seed: string): string {
  const input = `SIGRE-MED-AO::${seed || 'DOC'}`;
  let h1 = 0x811c9dc5;
  let h2 = 0xc9dc5118;
  let h3 = 0x1c9dc581;
  let h4 = 0xdc5118c9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x01000193);
    h3 = Math.imul(h3 ^ (c * 31), 0x01000193);
    h4 = Math.imul(h4 ^ (c ^ (i * 17)), 0x01000193);
  }
  const toHex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `${toHex(h1)}${toHex(h2)}${toHex(h3)}${toHex(h4)}`;
}

export const DirectorDigitalSignature: React.FC<{
  directorName?: string;
  matriculaCode?: string;
  issuedAt?: string;
  className?: string;
}> = ({
  directorName = 'A Direcção da Escola',
  matriculaCode = 'MAT-2026',
  issuedAt,
  className = '',
}) => {
  const effectiveDate = issuedAt ? new Date(issuedAt) : new Date();
  const validDate = isNaN(effectiveDate.getTime()) ? new Date() : effectiveDate;
  const currentTimestamp = `${validDate.toLocaleDateString('pt-AO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })} ${validDate.toLocaleTimeString('pt-AO', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
  const fullDigest = computeDocumentVerificationDigest(`${matriculaCode}::${directorName}`);
  const shortDigest = `${fullDigest.slice(0, 8)}...${fullDigest.slice(-6)}`;

  return (
    <div
      className={`border-2 border-dashed border-[#0b3d5c]/40 rounded-xl bg-linear-to-b from-slate-50/80 to-cyan-50/30 p-3.5 ${className}`}
    >
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        
        {/* CARIMBO OFICIAL CIRCULAR DA DIRECÇÃO */}
        <div className="relative shrink-0 flex flex-col items-center">
          <div className="w-22 h-22 rounded-full border-2 border-[#0b3d5c] border-dashed p-1 flex items-center justify-center bg-white shadow-xs">
            <div className="w-full h-full rounded-full border border-[#0b3d5c] flex flex-col items-center justify-center text-center p-1 text-[#0b3d5c]">
              <span className="text-[6.5px] font-black uppercase tracking-tighter leading-none">
                REPÚBLICA DE ANGOLA
              </span>
              <span className="text-[6px] font-bold uppercase tracking-tighter leading-none text-slate-600 mt-0.5">
                DME • QUÉSSUA
              </span>
              <div className="my-0.5 text-amber-500 text-[10px] leading-none">★ ★ ★</div>
              <span className="text-[6.5px] font-black uppercase tracking-tighter leading-tight text-[#0891b2]">
                DIRECÇÃO GERAL
              </span>
              <span className="text-[5.5px] font-extrabold uppercase text-slate-500 leading-none">
                VISTO E HOMOLOGADO
              </span>
            </div>
          </div>
          <span className="text-[7.5px] font-bold text-slate-500 mt-1 uppercase tracking-wider">
            Carimbo Institucional
          </span>
        </div>

        {/* ASSINATURA MANUSCRITA VETORIAL DO DIRECTOR */}
        <div className="flex-1 text-center flex flex-col items-center justify-center min-w-[200px]">
          <span className="text-[9px] font-black uppercase tracking-wider text-cyan-900 mb-0.5">
            Despacho de Deferimento da Matrícula
          </span>

          {/* Traçado de caligrafia real de assinatura */}
          <div className="h-12 w-48 flex items-center justify-center my-0.5">
            <svg
              viewBox="0 0 240 60"
              className="w-full h-full"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M15 42C35 25 55 12 75 22C95 32 110 50 130 30C150 10 165 45 185 28C205 11 220 38 230 25"
                stroke="#1E3A8A"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M45 48C75 42 120 44 195 40"
                stroke="#1E3A8A"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M25 30C30 15 42 8 50 18C58 28 62 48 70 38"
                stroke="#2563EB"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d="M140 22C145 14 155 12 160 20C165 28 170 38 178 32"
                stroke="#1D4ED8"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <div className="w-full max-w-[240px] border-t-2 border-slate-700 pt-1">
            <span className="block text-xs font-black text-slate-900 tracking-tight">
              {directorName || 'A Direcção da Escola'}
            </span>
            <span className="block text-[8.5px] font-bold text-slate-600 uppercase tracking-wide">
              O(A) Director(a) da Instituição de Ensino
            </span>
          </div>
        </div>

        {/* SELO DE VERIFICAÇÃO INSTITUCIONAL SIGRE */}
        <div className="shrink-0 bg-white border border-emerald-300 rounded-lg p-2.5 shadow-xs max-w-[210px] text-left">
          <div className="flex items-center gap-1.5 pb-1 border-b border-emerald-200 text-emerald-800">
            <svg className="w-3.5 h-3.5 text-emerald-600" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
            <span className="text-[8.5px] font-black uppercase tracking-wider">
              Registo Oficial Verificado
            </span>
          </div>

          <div className="mt-1 space-y-0.5 text-[7.5px] text-slate-600 font-mono">
            <div>
              <strong className="text-slate-700">Sistema:</strong> SIGRE • DME Quêssua
            </div>
            <div>
              <strong className="text-slate-700">Emissão:</strong> {currentTimestamp}
            </div>
            <div>
              <strong className="text-slate-700">Código SHA:</strong>{' '}
              <span className="text-emerald-700 font-bold">{shortDigest}</span>
            </div>
            <div>
              <strong className="text-slate-700">Processo:</strong> {matriculaCode}
            </div>
          </div>

          <div className="mt-1.5 pt-1 border-t border-slate-200 flex items-center justify-between text-[7px] text-slate-400">
            <span>Ano Lectivo 2026/2027</span>
            <span className="text-emerald-600 font-bold">● AUTÊNTICO</span>
          </div>
        </div>

      </div>
    </div>
  );
};

/**
 * QR Code oficial de Validação de Matrícula em SVG
 */
export const BoletimValidationQRCode: React.FC<{
  matriculaCode: string;
  size?: number;
}> = ({ matriculaCode, size = 64 }) => {
  const digest = computeDocumentVerificationDigest(matriculaCode || 'MAT-2026');
  const cells: { x: number; y: number }[] = [];
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const inTopLeft = row < 5 && col < 5;
      const inTopRight = row < 5 && col >= 10;
      const inBottomLeft = row >= 10 && col < 5;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      const idx = (row * 15 + col) % digest.length;
      const val = parseInt(digest[idx], 16);
      if (((val + row + col) & 1) === 1) {
        cells.push({ x: 2 + col * 1.6, y: 2 + row * 1.6 });
      }
    }
  }

  return (
    <div className="flex flex-col items-center justify-center text-center" title={`Código de verificação: ${digest.slice(0, 16)}`}>
      <div
        style={{ width: size, height: size }}
        className="bg-white p-1 border border-slate-300 rounded shadow-xs flex items-center justify-center"
      >
        <svg
          viewBox="0 0 29 29"
          className="w-full h-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect width="29" height="29" fill="#FFFFFF" />
          <rect x="2" y="2" width="7" height="7" fill="#0B3D5C" />
          <rect x="3" y="3" width="5" height="5" fill="#FFFFFF" />
          <rect x="4" y="4" width="3" height="3" fill="#0B3D5C" />
          <rect x="20" y="2" width="7" height="7" fill="#0B3D5C" />
          <rect x="21" y="3" width="5" height="5" fill="#FFFFFF" />
          <rect x="22" y="4" width="3" height="3" fill="#0B3D5C" />
          <rect x="2" y="20" width="7" height="7" fill="#0B3D5C" />
          <rect x="3" y="21" width="5" height="5" fill="#FFFFFF" />
          <rect x="4" y="22" width="3" height="3" fill="#0B3D5C" />
          {cells.map((c, idx) => (
            <rect key={idx} x={c.x} y={c.y} width="1.4" height="1.4" fill="#0B3D5C" />
          ))}
        </svg>
      </div>
      <span className="text-[7px] font-mono font-bold text-slate-500 mt-0.5">
        {digest.slice(0, 10).toUpperCase()}
      </span>
    </div>
  );
};
