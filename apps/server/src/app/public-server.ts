import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { ErrorMessage } from '@tiktok-gift-counter/shared';

import type { ServerConfig } from '../config.js';
import { handleClientMessage } from '../realtime/client-message.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { AppState } from '../state/app-state.js';
import { tokensEqual } from '../util/token.js';

export interface PublicServerDeps {
  config: ServerConfig;
  state: AppState;
  hub: RealtimeHub;
  logger?: boolean;
}

function queryToken(query: unknown): string | undefined {
  if (typeof query !== 'object' || query === null) return undefined;
  const token = (query as Record<string, unknown>).token;
  return typeof token === 'string' ? token : undefined;
}

/**
 * Tünele açılan tek sunucu. Yalnızca token korumalı overlay sayfasını
 * ve salt okunur WebSocket yayınını sunar; yönetim uçları burada yoktur.
 */
export async function buildPublicServer(deps: PublicServerDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 16 * 1024,
    trustProxy: false,
    // İstek URL'leri (overlay token'ı dahil) loglara yazılmasın.
    logController: new LogController({ disableRequestLogging: true }),
  });

  await app.register(fastifyWebsocket);

  // Token, WebSocket yükseltmesi tamamlanmadan önce doğrulanır.
  const requireOverlayToken = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const token = queryToken(request.query);
    if (!tokensEqual(token, deps.config.overlayToken)) {
      await reply.code(401).send({ error: 'Geçersiz overlay token.' });
    }
  };

  if (existsSync(deps.config.overlayDistDir)) {
    await app.register(fastifyStatic, {
      root: deps.config.overlayDistDir,
      prefix: '/overlay-assets/',
      decorateReply: false,
    });
  }

  app.get('/overlay/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    if (!tokensEqual(token, deps.config.overlayToken)) {
      // Geçersiz token için 404: geçerli token'lar hakkında bilgi sızdırma.
      return reply.code(404).send({ error: 'Bulunamadı' });
    }

    const indexPath = join(deps.config.overlayDistDir, 'index.html');
    if (!existsSync(indexPath)) {
      return reply
        .code(503)
        .send({ error: 'Overlay henüz derlenmedi. `npm run build` komutunu çalıştırın.' });
    }

    return reply
      .header('cache-control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(await readFile(indexPath, 'utf8'));
  });

  app.get('/ws', { websocket: true, preValidation: requireOverlayToken }, (socket, request) => {
    // Savunma katmanı: yükseltme öncesi kontrol geçilse bile token yeniden doğrulanır.
    const token = queryToken(request.query);
    if (!tokensEqual(token, deps.config.overlayToken)) {
      const error: ErrorMessage = {
        type: 'error',
        code: 'UNAUTHORIZED',
        message: 'Geçersiz overlay token.',
      };
      socket.send(JSON.stringify(error));
      socket.close(1008, 'Unauthorized');
      return;
    }

    deps.hub.addPublic(socket);
    socket.send(JSON.stringify(deps.state.createHello('overlay')));
    socket.on('message', (raw) => handleClientMessage(raw, socket));
  });

  return app;
}
