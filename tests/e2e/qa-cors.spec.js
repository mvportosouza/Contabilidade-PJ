import { expect, test } from '@playwright/test';

const approvedQaBackendId = 'iuthzochhxqhqawvymvu';
const approvedQaOrigin = 'https://contabilidade-pj-git-qa-mvportosouza.vercel.app';
const endpoint = `https://${approvedQaBackendId}.supabase.co/functions/v1/delete-account`;

test('QA CORS allows the exact QA preflight origin and does not reflect an untrusted origin', async ({ request }) => {
  expect(process.env.E2E_QA_BACKEND_ID).toBe(approvedQaBackendId);
  expect(process.env.E2E_QA_EXPECTED_BACKEND_ID).toBe(approvedQaBackendId);

  const allowed = await request.fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
      Origin: approvedQaOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization, x-client-info, apikey, content-type',
    },
  });

  expect(allowed.status()).toBe(204);
  expect(allowed.headers()['access-control-allow-origin']).toBe(approvedQaOrigin);
  expect(allowed.headers()['access-control-allow-methods']).toContain('POST');
  expect(allowed.headers()['access-control-allow-methods']).toContain('OPTIONS');
  expect(allowed.headers()['access-control-allow-headers']).toContain('authorization');
  expect(allowed.headers()['access-control-allow-headers']).toContain('content-type');
  expect(allowed.headers().vary?.toLowerCase()).toContain('origin');

  const untrustedOrigin = 'https://origin-nao-aprovada.example';
  const rejected = await request.fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
      Origin: untrustedOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization, content-type',
    },
  });

  // The edge function returns its fixed QA allow-origin, never a reflected
  // caller origin or wildcard; a browser therefore blocks this origin.
  expect(rejected.status()).toBe(204);
  expect(rejected.headers()['access-control-allow-origin']).toBe(approvedQaOrigin);
  expect(rejected.headers()['access-control-allow-origin']).not.toBe(untrustedOrigin);
  expect(rejected.headers()['access-control-allow-origin']).not.toBe('*');
});
