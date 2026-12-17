import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolService, toolDefinitions } from './tool-service.js';

const frontendDirectory = fileURLToPath(new URL('../frontend/', import.meta.url));
const statusByCode = { forbidden: 403, not_found: 404, invalid_request: 400, needs_clarification: 409 };

function sendResult(response, result) {
  if (!result.ok) return response.status(statusByCode[result.error.code] ?? 400).json(result);
  return response.status(200).json(result);
}

export function createApp({
  service = new ToolService(),
  distDirectory = path.join(frontendDirectory, 'dist'),
  trustedIdentityHeaders = process.env.NODE_ENV === 'production',
  resetToken = process.env.ALCOVIA_RESET_TOKEN ?? '',
} = {}) {
  const app = express();
  const identityFromRequest = (request, body = {}) => trustedIdentityHeaders
    ? {
        caller_id: request.get('x-authenticated-caller-id'),
        role: request.get('x-authenticated-role'),
      }
    : { caller_id: body.caller_id, role: body.role };
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '32kb', strict: true }));

  app.get('/health', (_request, response) => response.json({ ok: true, data: { status: 'ok' } }));
  app.get('/session', (request, response) => {
    const identity = trustedIdentityHeaders
      ? identityFromRequest(request)
      : { caller_id: process.env.ALCOVIA_CALLER_ID ?? 'P001', role: process.env.ALCOVIA_ROLE ?? 'parent' };
    if (!identity.caller_id || !identity.role) return sendResult(response, { ok: false, error: { code: 'forbidden', message: 'A signed-in account is required.' } });
    return sendResult(response, service.identityProfile(identity));
  });
  app.get('/tools', (_request, response) => response.json({ tools: toolDefinitions }));
  app.post('/reset', async (request, response) => {
    if (trustedIdentityHeaders) {
      const provided = Buffer.from(request.get('x-admin-reset-token') ?? '');
      const expected = Buffer.from(resetToken);
      if (!expected.length || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        return sendResult(response, { ok: false, error: { code: 'forbidden', message: 'Administrative authorization is required to reset service data.' } });
      }
    }
    return sendResult(response, await service.reset());
  });
  app.post('/tools/:toolName', async (request, response) => {
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const identity = identityFromRequest(request, body);
    if (!identity.caller_id || !identity.role) return sendResult(response, { ok: false, error: { code: 'forbidden', message: 'A signed-in account is required.' } });
    const result = await service.execute(request.params.toolName, identity, body.args);
    return sendResult(response, result);
  });

  app.use('/tools', (_request, response) => sendResult(response, { ok: false, error: { code: 'not_found', message: 'That tool endpoint does not exist.' } }));
  app.use('/reset', (_request, response) => sendResult(response, { ok: false, error: { code: 'not_found', message: 'That endpoint does not exist.' } }));
  app.use(express.static(distDirectory, { maxAge: '1h', fallthrough: true }));
  app.use((request, response, next) => {
    if (request.method !== 'GET' || !fs.existsSync(path.join(distDirectory, 'index.html'))) return next();
    return response.sendFile('index.html', { root: distDirectory }, (error) => {
      if (error) next(error);
    });
  });
  app.use((_request, response) => sendResult(response, { ok: false, error: { code: 'not_found', message: 'That endpoint does not exist.' } }));
  app.use((error, _request, response, _next) => {
    if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
      return sendResult(response, { ok: false, error: { code: 'invalid_request', message: 'Request body must be valid JSON.' } });
    }
    console.error('Unhandled Alcovia request error', error);
    return sendResult(response, { ok: false, error: { code: 'invalid_request', message: 'The request could not be completed.' } });
  });
  return app;
}