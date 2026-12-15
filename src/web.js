import { createServer } from 'node:http';

// Render web services must listen on 0.0.0.0:$PORT.
export function startWeb(client) {
  const port = process.env.PORT || 10000;
  return createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ bot: client.isReady() ? 'online' : 'connecting', uptime: Math.floor(process.uptime()) }));
  }).listen(port, '0.0.0.0', () => console.log(`Web server on port ${port}`));
}
