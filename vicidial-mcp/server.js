import 'dotenv/config';
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { registerViciTools } from './vicidial.js';
import { registerReportTools } from './vicidial_reports.js';
import { registerAdminTools } from './vicidial_admin.js';

if (!process.env.MCP_TOKEN || process.env.MCP_TOKEN.length < 32) {
  console.error('MCP_TOKEN missing or too short (min 32 chars). Refusing to start.');
  process.exit(1);
}

for (const key of ['VICI_API_URL', 'VICI_API_USER', 'VICI_API_PASS', 'VICI_ADMIN_URL', 'VICI_ADMIN_USER', 'VICI_ADMIN_PASS', 'VICI_DB_HOST', 'VICI_DB_RO_USER', 'VICI_DB_RO_PASS', 'VICI_DB_RW_USER', 'VICI_DB_RW_PASS']) {
  if (!process.env[key]) {
    console.error(`${key} missing in .env. Refusing to start.`);
    process.exit(1);
  }
}

function buildServer() {
  const server = new McpServer({ name: 'dialer-mcp', version: '3.0.0' });
  registerViciTools(server);
  registerReportTools(server);
  registerAdminTools(server);
  return server;
}

const app = express();
app.use(express.json());

app.use('/mcp', (req, res, next) => {
  if (req.headers.authorization !== `Bearer ${process.env.MCP_TOKEN}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
});

app.post('/mcp', async (req, res) => {
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get('/mcp', (req, res) => res.status(405).json({ error: 'method not allowed' }));
app.delete('/mcp', (req, res) => res.status(405).json({ error: 'method not allowed' }));

app.get('/health', (req, res) => res.json({ ok: true }));

const port = Number(process.env.MCP_PORT || 3100);
app.listen(port, '127.0.0.1', () => console.log(`dialer-mcp listening on 127.0.0.1:${port}`));
