import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from '../server/app.ts';

function startTestServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const app = createApiApp();
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('GET /api/health returns structured API health and honest DB status', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.data.api, 'ok');
    assert.ok(['connected', 'unconfigured', 'disconnected'].includes(body.data.database));
    assert.equal(body.data.projectRef, 'wjrrcvljhkciuzgmdxck');
  } finally {
    server.close();
  }
});

test('Protected endpoints reject unauthenticated access', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    for (const path of ['/api/auth/me', '/api/products', '/api/sales', '/api/waiters', '/api/reports/dashboard']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.ok(res.status === 401 || res.status === 503, `Expected 401/503 for ${path}, got ${res.status}`);
    }
  } finally {
    server.close();
  }
});

test('Unknown API route returns 404 JSON envelope', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/nonexistent-endpoint`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'NOT_FOUND');
  } finally {
    server.close();
  }
});

test('SQL injection payload in login route is rejected safely', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GalaxyInnPOS' },
      body: JSON.stringify({ identifier: "' OR '1'='1", password: "' OR '1'='1" }),
    });
    assert.ok(res.status === 401 || res.status === 503 || res.status === 400);
  } finally {
    server.close();
  }
});
