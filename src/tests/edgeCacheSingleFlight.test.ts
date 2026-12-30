import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CACHE_CONTROL,
  SingleFlightCoalescer,
  appendVaryHeader,
  computeFileWeakEtag,
  computeWeakEtag,
  isIfNoneMatchFresh,
} from '../../server/httpCacheUtils';

describe('Lote A — Cloudflare Edge Caching, ETag/304 & Single-Flight Coalescing', () => {
  test('ETag helpers and If-None-Match RFC 9110 weak comparison', () => {
    const etagA = computeWeakEtag('catalog-v1');
    const etagB = computeWeakEtag('catalog-v2');
    assert.match(etagA, /^W\/"[0-9a-f]{16}"$/);
    assert.notEqual(etagA, etagB);

    assert.equal(isIfNoneMatchFresh(etagA, etagA), true);
    assert.equal(isIfNoneMatchFresh(etagA.replace(/^W\//, ''), etagA), true);
    assert.equal(isIfNoneMatchFresh(`"other", ${etagA}`, etagA), true);
    assert.equal(isIfNoneMatchFresh('*', etagA), true);
    assert.equal(isIfNoneMatchFresh(etagB, etagA), false);
    assert.equal(isIfNoneMatchFresh(undefined, etagA), false);

    const fileTag = computeFileWeakEtag(2048, 1735500000000);
    assert.match(fileTag, /^W\/"[0-9a-z]+-[0-9a-z]+"$/);
  });

  test('SingleFlightCoalescer coalesces concurrent stampede into 1 factory call', async () => {
    const sf = new SingleFlightCoalescer<string>();
    let invocations = 0;

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        sf.run('cover:official-1', async () => {
          invocations += 1;
          await new Promise((r) => setTimeout(r, 15));
          return 'ok-cover';
        })
      )
    );

    assert.equal(invocations, 1);
    assert.equal(sf.activeCount, 0);
    assert.ok(results.every((r) => r === 'ok-cover'));
  });

  test('appendVaryHeader appends unique tokens without duplicating', () => {
    const headers: Record<string, string> = {};
    const mockRes: any = {
      getHeader: (name: string) => headers[name.toLowerCase()],
      setHeader: (name: string, val: string) => {
        headers[name.toLowerCase()] = val;
      },
    };
    appendVaryHeader(mockRes, 'Accept-Encoding');
    appendVaryHeader(mockRes, 'accept-encoding');
    appendVaryHeader(mockRes, 'Origin');
    assert.equal(headers['vary'], 'Accept-Encoding, Origin');
  });

  test('Guardrail 1 & private-by-default headers in server routes', () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
    const inideSrc = fs.readFileSync(path.join(process.cwd(), 'server', 'inideMaterialsRoutes.ts'), 'utf-8');
    const portalSrc = fs.readFileSync(path.join(process.cwd(), 'server', 'demandsAndPortalRoutes.ts'), 'utf-8');

    // Default private, no-store on /api/*
    assert.ok(serverSrc.includes('res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE)'));
    assert.equal(CACHE_CONTROL.PRIVATE_NO_STORE, 'private, no-store');

    // Guardrail 1: legacy header without query -> private, no-store
    assert.ok(inideSrc.includes('const usedLegacyHeaderOnly = !rawQuerySchool && Boolean(rawHeaderSchool)'));
    assert.ok(inideSrc.includes('if (usedLegacyHeaderOnly)'));
    assert.ok(inideSrc.includes("res.setHeader('Cache-Control', CACHE_CONTROL.PRIVATE_NO_STORE)"));

    // Single-flight for covers, HEAD probes, and sync gzip
    assert.ok(inideSrc.includes('coverSingleFlight.run('));
    assert.ok(inideSrc.includes('headProbeSingleFlight.run('));
    assert.ok(serverSrc.includes('syncGzipSingleFlight'));

    // Public portal config & runtime version use Cloudflare s-maxage + ETag/304
    assert.ok(portalSrc.includes('CACHE_CONTROL.PUBLIC_PORTAL_CONFIG'));
    assert.ok(portalSrc.includes('isIfNoneMatchFresh'));
    assert.ok(serverSrc.includes('CACHE_CONTROL.PUBLIC_RUNTIME_VERSION'));
    assert.ok(serverSrc.includes('getCachedPublicRuntime'));
  });
});
