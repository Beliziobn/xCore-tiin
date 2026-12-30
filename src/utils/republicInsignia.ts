/**
 * Thin wrapper around existing angolaEmblem utility so Secretariat previews and PDFs
 * reuse the exact official Republic of Angola insignia asset bundled in SIGRE.
 */
export {
  ANGOLA_EMBLEM_ASSET_URL as REPUBLIC_INSIGNIA_SRC,
  getAngolaEmblemPngDataUrl as loadRepublicInsigniaPngDataUrl,
  getCachedAngolaEmblemSrc as getCachedRepublicInsigniaSrc,
  preloadAngolaEmblemPng as preloadRepublicInsignia,
} from './angolaEmblem';
