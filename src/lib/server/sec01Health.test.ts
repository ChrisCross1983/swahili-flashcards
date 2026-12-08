import { describe, expect, it } from 'vitest';
import { waitHttp } from '../../../scripts/sec01-health.mjs';

describe('SEC-01 healthchecks', () => {
    it('checks Supabase before a Next.js process exists', async () => {
        const status = await waitHttp('http://127.0.0.1:12345/auth/v1/health', {
            fetchImpl: async () => new Response(null, { status: 200 }),
        });
        expect(status).toBe(200);
    });

    it('reports an exited Next.js process without requesting HTTP', async () => {
        await expect(waitHttp('http://127.0.0.1:12345/api/cards/media', {
            appProcess: { exitCode: 1, signalCode: null, output: 'Module not found' },
            fetchImpl: async () => { throw new Error('HTTP should not be requested'); },
        })).rejects.toThrow(/exited before HTTP response.*could not resolve a module/);
    });

    it('accepts HTTP 401 as route readiness', async () => {
        const status = await waitHttp('http://127.0.0.1:12345/api/cards/media', {
            appProcess: { exitCode: null, signalCode: null },
            method: 'POST', expectedStatuses: [401],
            fetchImpl: async () => new Response(null, { status: 401 }),
        });
        expect(status).toBe(401);
    });
});
