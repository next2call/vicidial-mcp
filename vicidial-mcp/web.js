import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, run, MCPServerStreamableHttp, setTracingDisabled } from '@openai/agents';
import { aisdk } from '@openai/agents-extensions/ai-sdk';
import { createAnthropic } from '@ai-sdk/anthropic';

if (!process.env.UI_PASSWORD || process.env.UI_PASSWORD.length < 10) {
  console.error('UI_PASSWORD missing or too short (min 10 chars). Refusing to start.');
  process.exit(1);
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ANTHROPIC_API_KEY missing in .env. Refusing to start.');
  process.exit(1);
}

setTracingDisabled(true);
const model = aisdk(
  createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(process.env.CLAUDE_MODEL || 'claude-haiku-5-5')
);

const dialer = new MCPServerStreamableHttp({
  name: 'dialer',
  url: `http://127.0.0.1:${process.env.MCP_PORT || 3100}/mcp`,
  requestInit: { headers: { Authorization: `Bearer ${process.env.MCP_TOKEN}` } },
  cacheToolsList: true,
  toolFilter:
    process.env.AGENT_ALLOWED_TOOLS === 'ALL'
      ? undefined
      : { allowedToolNames: (process.env.AGENT_ALLOWED_TOOLS || 'vici_version').split(',') },
});
await dialer.connect();

const agent = new Agent({
  name: 'Dialer Ops Agent',
  model,
  instructions: [
    'You are the admin assistant for a VICIdial call center. You act only through the vici_ tools and never guess data.',
    'Tool choice: vici_report_* for numbers and metrics (drop %, calls per agent, dispositions, hourly, daily, inbound, pause codes, lists, live overview). ',
    'vici_db_query only when no report fits. vici_admin_* for creating, copying and deleting campaigns, user groups, in-groups, campaign statuses, pause codes and lead recycle rules, ',
    'and vici_admin_update_settings / vici_admin_get_settings for any setting of a campaign, list, user, user group, in-group, DID, call time or script. ',
    'The other vici_ tools are the VICIdial API (users, leads, lists, phones, DIDs, DNC, recordings). ',
    'Agents are assigned to campaigns through their user group: use vici_admin_set_user_group_campaigns or change the user group of the user.',
    'Dates: when the user says today, yesterday, this week or last month, work out the exact YYYY-MM-DD dates before calling a report.',
    'Drop rate: report drop_pct_of_answered as the main drop % (VICIdial style) and mention drop_pct_of_calls only if asked.',
    'Before settings changes, call vici_admin_get_settings with search to find the exact setting name; never invent setting names.',
    'If a required field is missing or a tool reports a validation error, ask the user for the exact missing values. Never invent passwords, groups, levels or IDs.',
    'If a tool returns CONFIRMATION REQUIRED, describe exactly what will change (the preview table) and ask the user to reply yes; only then call again with confirm=YES.',
    'For uploading many leads from a file, tell the user to use the Upload leads button at the top of the screen.',
    'The chat screen shows every tool result as a card with tables, charts and status badges, so never paste raw tool output or rebuild tables. ',
    'Summarize in 1 to 3 short lines with the key numbers or the meaning of the success or error. Never say you cannot show graphics.',
  ].join(' '),
  mcpServers: [dialer],
});

const sessions = new Map();
const MAX_HISTORY_ITEMS = 60;

const app = express();

const LEAD_FIELDS = {
  phone_number: 16, phone_code: 4, title: 4, first_name: 30, middle_initial: 1, last_name: 30, address1: 100, address2: 100,
  address3: 100, city: 50, state: 2, province: 50, postal_code: 10, country_code: 3, gender: 1, date_of_birth: 10,
  alt_phone: 12, email: 70, security_phrase: 100, comments: 255, vendor_lead_code: 20, source_id: 50, rank: 5, owner: 20,
};

function toolText(content) {
  return (Array.isArray(content) ? content : [content]).map((c) => c?.text ?? '').join('\n');
}

app.post('/api/leads/import', express.json({ limit: '3mb' }), async (req, res) => {
  const session = sessionOf(req);
  if (!session) return res.status(401).json({ error: 'Please log in' });
  const { list_id, phone_code, duplicate_check, add_to_hopper, rows } = req.body || {};
  if (!/^\d{3,12}$/.test(String(list_id || ''))) return res.status(400).json({ error: 'Choose a valid list' });
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) return res.status(400).json({ error: 'Send 1 to 500 rows per batch' });
  if (session.importing) return res.status(429).json({ error: 'Another upload is still running in this session' });

  session.importing = true;
  const results = new Array(rows.length);
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const i = next++;
      const args = { list_id: String(list_id), phone_code: String(phone_code || '1') };
      for (const [field, max] of Object.entries(LEAD_FIELDS)) {
        let v = rows[i]?.[field];
        if (v === undefined || v === null || String(v).trim() === '') continue;
        v = String(v).trim();
        if (field === 'phone_number' || field === 'phone_code' || field === 'alt_phone') v = v.replace(/\D/g, '');
        if (field === 'gender') v = v[0].toUpperCase();
        if (field === 'state' || field === 'country_code') v = v.toUpperCase();
        if (field === 'rank') v = v.replace(/\D/g, '');
        if (v) args[field] = v.slice(0, max);
      }
      if (args.gender && !['M', 'F', 'U'].includes(args.gender)) delete args.gender;
      if (args.date_of_birth && !/^\d{4}-\d{2}-\d{2}$/.test(args.date_of_birth)) delete args.date_of_birth;
      if (duplicate_check) args.duplicate_check = String(duplicate_check);
      if (add_to_hopper === 'Y') args.add_to_hopper = 'Y';
      if (!args.phone_number) {
        results[i] = { row: i, status: 'error', message: 'phone number missing' };
        continue;
      }
      try {
        const text = toolText(await dialer.callTool('vici_add_lead', args));
        const line = text.split('\n')[0];
        const status = /^SUCCESS/.test(line) ? 'added' : /DUPLICATE/i.test(text) ? 'duplicate' : 'error';
        results[i] = { row: i, status, phone: args.phone_number, lead_id: status === 'added' ? line.split(' - ')[1]?.split('|')[3] : undefined, message: status === 'added' ? '' : line.slice(0, 200) };
      } catch (err) {
        results[i] = { row: i, status: 'error', phone: args.phone_number, message: String(err?.message || err).replace(/^.*Invalid arguments for tool \S+: /s, '').slice(0, 200) };
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Number(process.env.LEAD_IMPORT_CONCURRENCY || 4) }, worker));
  } finally {
    session.importing = false;
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), import: list_id, rows: rows.length, added: results.filter((r) => r.status === 'added').length }));
  res.json({ results });
});

app.use(express.json({ limit: '20kb' }));
app.use(
  express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'public'), {
    setHeaders: (res, file) => {
      if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

function sessionOf(req) {
  const match = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/);
  return match ? sessions.get(match[1]) : null;
}

app.post('/api/login', (req, res) => {
  const given = Buffer.from(String(req.body?.password || ''));
  const want = Buffer.from(process.env.UI_PASSWORD);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return res.status(401).json({ error: 'Wrong password' });
  }
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { history: [], busy: false, created: Date.now() });
  res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  res.json({ loggedIn: Boolean(sessionOf(req)) });
});

app.post('/api/logout', (req, res) => {
  const match = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/);
  if (match) sessions.delete(match[1]);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/lists', async (req, res) => {
  if (!sessionOf(req)) return res.status(401).json({ error: 'Please log in' });
  try {
    const lines = toolText(await dialer.callTool('vici_report_lists_overview', {})).split('\n').filter((l) => l.includes('|'));
    const header = lines[0]?.split('|') || [];
    res.json({ lists: lines.slice(1).map((l) => Object.fromEntries(l.split('|').map((v, i) => [header[i], v]))) });
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/reset', (req, res) => {
  const session = sessionOf(req);
  if (!session) return res.status(401).json({ error: 'Please log in' });
  session.history = [];
  res.json({ ok: true });
});

app.post('/api/chat', async (req, res) => {
  const session = sessionOf(req);
  if (!session) return res.status(401).json({ error: 'Please log in' });

  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Empty message' });
  if (session.busy) return res.status(429).json({ error: 'Previous command is still running' });

  session.busy = true;
  const started = Date.now();
  try {
    const result = await run(agent, [...session.history, { role: 'user', content: message }]);
    const history = result.history.filter((item) => item.type !== 'reasoning');
    let cut = Math.max(0, history.length - MAX_HISTORY_ITEMS);
    while (cut > 0 && cut < history.length && history[cut].role !== 'user') cut += 1;
    session.history = cut >= history.length ? [] : history.slice(cut);
    console.log(JSON.stringify({ at: new Date().toISOString(), message, ms: Date.now() - started }));
    const tools = result.newItems
      .filter((item) => item.type === 'tool_call_output_item')
      .map((item) => {
        let out = item.output;
        if (typeof out === 'string') {
          try {
            out = JSON.parse(out);
          } catch {}
        }
        if (Array.isArray(out)) out = out.map((part) => part?.text ?? '').join('\n');
        else if (out && typeof out === 'object') out = out.text ?? JSON.stringify(out);
        return { name: item.rawItem?.name || 'tool', text: String(out ?? '') };
      });
    res.json({ reply: String(result.finalOutput ?? ''), tools });
  } catch (err) {
    console.error('Agent run failed:', err?.message || err);
    if (/signature|thinking|messages\.\d+\./i.test(String(err?.message))) {
      session.history = [];
      return res.status(500).json({ error: 'The conversation memory was out of sync and has been cleared. Please send your message again.' });
    }
    res.status(500).json({ error: err?.message || 'Agent failed' });
  } finally {
    session.busy = false;
  }
});

setInterval(() => {
  const cutoff = Date.now() - 12 * 60 * 60 * 1000;
  for (const [sid, session] of sessions) if (session.created < cutoff) sessions.delete(sid);
}, 60 * 60 * 1000);

const port = Number(process.env.UI_PORT || 3200);
const host = process.env.UI_HOST || '127.0.0.1';
app.listen(port, host, () => console.log(`dialer-ui listening on ${host}:${port}`));