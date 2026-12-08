import { existsSync } from 'node:fs';
import { join } from 'node:path';

import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { LogController, type FastifyInstance } from 'fastify';

import type { ServerConfig } from '../config.js';
import { handleClientMessage } from '../realtime/client-message.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { AppState } from '../state/app-state.js';
import type { TikTokConnectionManager } from '../tiktok/connection-manager.js';
import type { TunnelController } from '../tunnel/cloudflare-tunnel.js';
import { isLoopbackOrigin } from '../util/origin.js';
import { COIN_CATALOG_RATE_TL_PER_COIN, listCoinCatalog } from '../gifts/coin-catalog.js';
import {
  errorMessage,
  parseGiftPriceInput,
  parseSettingsPatch,
  parseTestGiftInput,
  parseTikTokConnectInput,
} from '../validation.js';

export interface AdminServerDeps {
  config: ServerConfig;
  state: AppState;
  hub: RealtimeHub;
  tiktok?: TikTokConnectionManager;
  tunnel?: TunnelController;
  logger?: boolean;
}

/**
 * Yerel yönetim sunucusu. Yalnızca 127.0.0.1'e bağlanır ve tünele açılmaz.
 */
export async function buildAdminServer(deps: AdminServerDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 64 * 1024,
    trustProxy: false,
    // İstek URL'leri (overlay token'ı dahil) loglara yazılmasın.
    logController: new LogController({ disableRequestLogging: true }),
  });

  await app.register(fastifyWebsocket);

  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
      return;
    }
    if (!isLoopbackOrigin(request.headers.origin)) {
      return reply
        .code(403)
        .send({ error: 'Yalnızca yerel arayüzden gelen istekler kabul edilir.' });
    }
  });

  app.get('/api/status', async () => deps.state.toStatusSnapshot(deps.config));
  app.get('/api/settings', async () => deps.state.getSettings());
  app.get('/api/gift-prices', async () => deps.state.getGiftPrices());
  app.get('/api/pending-gifts', async () => deps.state.getPendingGifts());
  app.get('/api/gift-catalog', async () => ({
    rateTlPerCoin: COIN_CATALOG_RATE_TL_PER_COIN,
    items: listCoinCatalog(),
  }));

  app.put('/api/settings', async (request, reply) => {
    try {
      return await deps.state.updateSettings(parseSettingsPatch(request.body));
    } catch (error) {
      return reply.code(400).send({ error: errorMessage(error) });
    }
  });

  app.put('/api/gift-prices', async (request, reply) => {
    try {
      return await deps.state.setGiftPrice(parseGiftPriceInput(request.body));
    } catch (error) {
      return reply.code(400).send({ error: errorMessage(error) });
    }
  });

  app.post('/api/test/tick', async (_request, reply) => {
    if (!deps.config.allowTestEvents) {
      return reply.code(403).send({ error: 'Test olayları kapalı.' });
    }
    return { count: deps.state.tickTest() };
  });

  app.post('/api/session/reset', async () => deps.state.resetSession('manual_reset'));

  app.get('/api/tiktok/status', async () => deps.tiktok?.getStatus() ?? deps.state.getConnection());

  app.post('/api/tiktok/connect', async (request, reply) => {
    if (!deps.tiktok) {
      return reply.code(503).send({ error: 'TikTok bağlantı yöneticisi yapılandırılmadı.' });
    }
    try {
      return await deps.tiktok.start(parseTikTokConnectInput(request.body));
    } catch (error) {
      return reply.code(400).send({ error: errorMessage(error) });
    }
  });

  app.post('/api/tiktok/disconnect', async () => {
    if (!deps.tiktok) return deps.state.getConnection();
    return deps.tiktok.stop();
  });

  app.get('/api/tunnel/status', async () => deps.tunnel?.getStatus() ?? deps.state.getTunnel());

  app.post('/api/tunnel/start', async () => {
    deps.tunnel?.start();
    return deps.tunnel?.getStatus() ?? deps.state.getTunnel();
  });

  app.post('/api/tunnel/stop', async () => {
    if (!deps.tunnel) return deps.state.getTunnel();
    return deps.tunnel.stop();
  });

  app.get('/api/sessions', async () => deps.state.listSessionArchives());
  app.get('/api/sessions/export', async (_request, reply) => {
    const sessions = await deps.state.listSessionArchives();
    return reply
      .header('content-disposition', 'attachment; filename="session-archives.json"')
      .send({ version: 1, exportedAt: new Date().toISOString(), sessions });
  });
  app.get('/api/sessions/:id', async (request, reply) => {
    const { id } = request.params as { id?: unknown };
    if (typeof id !== 'string' || id.length < 1 || id.length > 128) {
      return reply.code(400).send({ error: 'Geçersiz oturum kimliği.' });
    }
    const record = await deps.state.getSessionArchive(id);
    if (!record) return reply.code(404).send({ error: 'Oturum bulunamadı.' });
    return record;
  });

  app.get('/api/connection/history', async () => ({
    metrics: deps.state.getPersistentConnectionMetrics(),
    history: deps.state.getConnectionHistory(),
  }));

  app.get('/api/tunnel/history', async () => ({
    status: deps.tunnel?.getStatus() ?? deps.state.getTunnel(),
    history: deps.state.getTunnelHistory(),
  }));

  app.get('/api/system/health', async () => deps.state.getSystemHealth(deps.config));

  app.post('/api/test/gift', async (request, reply) => {
    if (!deps.config.allowTestEvents) {
      return reply.code(403).send({ error: 'Test olayları kapalı.' });
    }
    try {
      const outcome = await deps.state.processGift(parseTestGiftInput(request.body), 'test');
      return { outcome: outcome.kind };
    } catch (error) {
      return reply.code(400).send({ error: errorMessage(error) });
    }
  });

  app.delete('/api/pending-gifts/:msgId', async (request, reply) => {
    const { msgId } = request.params as { msgId?: unknown };
    if (typeof msgId !== 'string' || msgId.length < 1 || msgId.length > 128) {
      return reply.code(400).send({ error: 'msgId 1-128 karakter olmalı' });
    }
    return deps.state.dismissPendingGift(msgId);
  });

  app.get('/ws', { websocket: true }, (socket, request) => {
    if (!isLoopbackOrigin(request.headers.origin)) {
      socket.close(1008, 'Forbidden origin');
      return;
    }
    deps.hub.addAdmin(socket);
    socket.send(JSON.stringify(deps.state.createHello('admin')));
    socket.on('message', (raw) => handleClientMessage(raw, socket));
  });

  const adminIndex = join(deps.config.adminDistDir, 'index.html');
  if (existsSync(adminIndex)) {
    await app.register(fastifyStatic, {
      root: deps.config.adminDistDir,
      prefix: '/',
      wildcard: false,
      decorateReply: false,
    });
  } else {
    app.get('/', async (_request, reply) =>
      reply
        .code(503)
        .type('text/plain; charset=utf-8')
        .send('Admin paneli henüz derlenmedi. `npm run build` komutunu çalıştırın.'),
    );
  }

  return app;
}
