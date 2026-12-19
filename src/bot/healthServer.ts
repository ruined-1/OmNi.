import { createServer, type Server } from 'node:http';
import type { Client } from 'discord.js';
import { env } from '../env.ts';

export function startHealthServer(client: Client): Server {
  return createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ bot: client.isReady() ? 'online' : 'connecting', uptime: Math.floor(process.uptime()) }));
  }).listen(env.port, '0.0.0.0', () => console.log(`Web server on port ${env.port}`));
}
