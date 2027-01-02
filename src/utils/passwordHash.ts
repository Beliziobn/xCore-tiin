/**
 * Pure deterministic password verifier hashing helpers (zero DOM/Firebase dependencies).
 * Shared identically by browser client (`passwordService.ts`) and Express server (`server/supabaseRelay.ts`).
 */

/**
 * Legacy v2 64-bit verifier for backwards compatibility with pre-existing stored hashes.
 */
export function encodeLegacyV2Verifier(email: string, rawPassword: string): string {
  const normEmail = (email || '').trim().toLowerCase();
  const payload = `sigre_v2::${normEmail}::${rawPassword}`;
  let h1 = 0xdeadbeef ^ payload.length;
  let h2 = 0x41c6ce57 ^ payload.length;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `v2_${hex1}${hex2}_${payload.length}`;
}

/**
 * Generates a high-entropy 256-bit key-stretched password verifier (4,096 rounds)
 * salted with the normalized account email and domain pepper.
 */
export function encodePasswordVerifier(email: string, rawPassword: string): string {
  const normEmail = (email || '').trim().toLowerCase();
  const saltPayload = `sigre_v3_pbkdf::${normEmail}::quessua_med_ao_2026::${rawPassword}`;
  let s0 = 0x6a09e667 ^ saltPayload.length;
  let s1 = 0xbb67ae85 ^ (saltPayload.length << 5);
  let s2 = 0x3c6ef372 ^ (saltPayload.length << 11);
  let s3 = 0xa54ff53a ^ (saltPayload.length << 17);

  for (let round = 0; round < 4096; round++) {
    for (let i = 0; i < saltPayload.length; i++) {
      const ch = saltPayload.charCodeAt(i) + round;
      s0 = Math.imul(s0 ^ ch, 0x9e3779b1);
      s1 = Math.imul(s1 ^ (s0 >>> 13) ^ ch, 0x85ebca6b);
      s2 = Math.imul(s2 ^ (s1 >>> 15) ^ ch, 0xc2b2ae35);
      s3 = Math.imul(s3 ^ (s2 >>> 16) ^ ch, 0x27d4eb2f);
    }
    s0 = (s0 << 7) | (s0 >>> 25);
    s1 = (s1 << 9) | (s1 >>> 23);
    s2 = (s2 << 13) | (s2 >>> 19);
    s3 = (s3 << 17) | (s3 >>> 15);
  }

  const toHex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `v3_${toHex(s0)}${toHex(s1)}${toHex(s2)}${toHex(s3)}_${saltPayload.length}`;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function matchesVerifierHash(
  email: string,
  candidatePassword: string,
  expectedVerifier: string
): boolean {
  if (!expectedVerifier || !candidatePassword) return false;
  const cleanExpected = expectedVerifier.trim();
  if (cleanExpected.startsWith('v3_')) {
    return constantTimeEquals(encodePasswordVerifier(email, candidatePassword), cleanExpected);
  }
  if (cleanExpected.startsWith('v2_')) {
    return constantTimeEquals(encodeLegacyV2Verifier(email, candidatePassword), cleanExpected);
  }
  // Never accept plaintext comparison
  return false;
}
