import { WebSocket } from 'ws';

import type { ServerToClientMessage } from '@tiktok-gift-counter/shared';

const HEARTBEAT_INTERVAL_MS = 25_000;

/** Public (overlay) ve admin WebSocket istemcilerini ayrı tutan yayın merkezi. */
export class RealtimeHub {
  readonly #publicClients = new Set<WebSocket>();
  readonly #adminClients = new Set<WebSocket>();
  readonly #alive = new WeakMap<WebSocket, boolean>();
  readonly #heartbeat: NodeJS.Timeout;

  constructor() {
    this.#heartbeat = setInterval(() => this.#sweep(), HEARTBEAT_INTERVAL_MS);
    this.#heartbeat.unref();
  }

  get publicClientCount(): number {
    return this.#publicClients.size;
  }

  get adminClientCount(): number {
    return this.#adminClients.size;
  }

  addPublic(socket: WebSocket): void {
    this.#publicClients.add(socket);
    this.#track(socket);
  }

  addAdmin(socket: WebSocket): void {
    this.#adminClients.add(socket);
    this.#track(socket);
  }

  broadcastPublic(message: ServerToClientMessage): void {
    this.#broadcast(this.#publicClients, message);
  }

  broadcastAdmin(message: ServerToClientMessage): void {
    this.#broadcast(this.#adminClients, message);
  }

  close(): void {
    clearInterval(this.#heartbeat);
    for (const clients of [this.#publicClients, this.#adminClients]) {
      for (const socket of clients) {
        socket.close(1001, 'Sunucu kapanıyor');
      }
      clients.clear();
    }
  }

  #track(socket: WebSocket): void {
    this.#alive.set(socket, true);
    socket.on('pong', () => this.#alive.set(socket, true));
    socket.on('close', () => this.#forget(socket));
    socket.on('error', () => this.#forget(socket));
  }

  #forget(socket: WebSocket): void {
    this.#publicClients.delete(socket);
    this.#adminClients.delete(socket);
    this.#alive.delete(socket);
  }

  #sweep(): void {
    for (const clients of [this.#publicClients, this.#adminClients]) {
      for (const socket of clients) {
        if (this.#alive.get(socket) === false) {
          socket.terminate();
          clients.delete(socket);
          continue;
        }
        this.#alive.set(socket, false);
        try {
          socket.ping();
        } catch {
          socket.terminate();
          clients.delete(socket);
        }
      }
    }
  }

  #broadcast(clients: Set<WebSocket>, message: ServerToClientMessage): void {
    const payload = JSON.stringify(message);
    for (const socket of clients) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(payload);
      }
    }
  }
}
