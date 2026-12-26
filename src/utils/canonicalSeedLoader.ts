/**
 * Loader dinâmico do seed canónico (`canonicalNetworkSeed.ts`).
 * Garante que o chunk `data-canonical-seed` (~1 MB) NUNCA entra no bundle inicial
 * de arranque nem é descarregado quando a base local ou o Supabase já têm dados.
 */

export type CanonicalSeedModule = typeof import('../data/canonicalNetworkSeed');

let cachedSeedModule: CanonicalSeedModule | null = null;
let inFlightSeedPromise: Promise<CanonicalSeedModule> | null = null;

export function getLoadedCanonicalSeedSync(): CanonicalSeedModule | null {
  return cachedSeedModule;
}

export async function loadCanonicalNetworkSeed(): Promise<CanonicalSeedModule> {
  if (cachedSeedModule) return cachedSeedModule;
  if (!inFlightSeedPromise) {
    inFlightSeedPromise = import('../data/canonicalNetworkSeed')
      .then((mod) => {
        cachedSeedModule = mod;
        return mod;
      })
      .finally(() => {
        inFlightSeedPromise = null;
      });
  }
  return inFlightSeedPromise;
}
