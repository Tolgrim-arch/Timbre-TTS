import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractApiErrorEnvelope,
  validateLocalBackendUrl,
} from '../engine/clients/localBackendClient';
import {
  DEFAULT_LOCAL_BACKEND_URL,
  LOCAL_BACKEND_API_VERSION,
  LOCAL_BACKEND_ENDPOINTS,
} from '../engine/contracts/localBackendContract';

test('localBackendContract exposes expected v1 endpoints', () => {
  assert.equal(LOCAL_BACKEND_API_VERSION, 'v1');
  assert.equal(DEFAULT_LOCAL_BACKEND_URL, 'http://127.0.0.1:7860');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.health, '/api/v1/health');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.models, '/api/v1/models');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.voices, '/api/v1/voices');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.capabilities, '/api/v1/capabilities');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.synthesize, '/api/v1/synthesize');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.jobStatus('abc 1'), '/api/v1/jobs/abc%201');
  assert.equal(LOCAL_BACKEND_ENDPOINTS.jobCancel('abc'), '/api/v1/jobs/abc/cancel');
});

test('validateLocalBackendUrl normalizes loopback and LAN addresses and rejects invalid schemes', () => {
  const loop = validateLocalBackendUrl('http://127.0.0.1:7860///');
  assert.equal(loop.valid, true);
  assert.equal(loop.normalizedUrl, 'http://127.0.0.1:7860');
  assert.equal(loop.isLoopback, true);
  assert.equal(loop.isPrivateLan, false);

  const lan = validateLocalBackendUrl('http://192.168.1.42:8000/');
  assert.equal(lan.valid, true);
  assert.equal(lan.normalizedUrl, 'http://192.168.1.42:8000');
  assert.equal(lan.isLoopback, false);
  assert.equal(lan.isPrivateLan, true);

  assert.equal(validateLocalBackendUrl('').valid, false);
  assert.equal(validateLocalBackendUrl('ftp://127.0.0.1:7860').valid, false);
  assert.equal(validateLocalBackendUrl('http://user:pass@127.0.0.1:7860').valid, false);
});

test('validateLocalBackendUrl detects mixed-content and PNA risks under https origin', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:' },
    };

    const lanCheck = validateLocalBackendUrl('http://192.168.1.25:7860');
    assert.equal(lanCheck.valid, true);
    assert.equal(lanCheck.isMixedContentBlocked, true);
    assert.ok(lanCheck.securityNotice);

    const loopCheck = validateLocalBackendUrl('http://127.0.0.1:7860');
    assert.equal(loopCheck.valid, true);
    assert.equal(loopCheck.isMixedContentBlocked, false);
    assert.equal(loopCheck.isPnaRisk, true);
    assert.ok(loopCheck.securityNotice);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('extractApiErrorEnvelope parses standard v1, FastAPI detail, and generic message envelopes', () => {
  const standard = extractApiErrorEnvelope({
    apiVersion: 'v1',
    error: {
      code: 'VOICE_NOT_FOUND',
      message: 'Voz no encontrada.',
      retryable: false,
      requestId: 'req_1',
    },
  });
  assert.equal(standard?.code, 'VOICE_NOT_FOUND');
  assert.equal(standard?.message, 'Voz no encontrada.');
  assert.equal(standard?.retryable, false);

  const fastApi = extractApiErrorEnvelope({ detail: 'Modelo no cargado' });
  assert.equal(fastApi?.code, 'HTTP_ERROR');
  assert.equal(fastApi?.message, 'Modelo no cargado');

  assert.equal(extractApiErrorEnvelope(null), undefined);
  assert.equal(extractApiErrorEnvelope({ ok: true }), undefined);
});
