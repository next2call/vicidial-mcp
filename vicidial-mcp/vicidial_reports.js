import { z } from 'zod';
import { dbRead, toTable, reply, SECRET_COLUMN } from './vicidial_db.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const range = {
  date_from: date.optional().describe('Start date YYYY-MM-DD, default today'),
  date_to: date.optional().describe('End date YYYY-MM-DD (inclusive), default same as date_from'),
};

const DROPS = "('DROP','XDROP','PDROP')";
const IN_DROPS = "('DROP','XDROP','TIMEOT','AFTHRS','NANQUE','IQNANQ','MAXCAL','QVMAIL')";
const STATUS_JOIN = (alias) => `LEFT JOIN vicidial_statuses s ON s.status=${alias}.status
  LEFT JOIN vicidial_campaign_statuses cs ON cs.status=${alias}.status AND cs.campaign_id=${alias}.campaign_id`;
const ANSWERED = "COALESCE(cs.human_answered,s.human_answered)='Y'";
const SALE = "COALESCE(cs.sale,s.sale)='Y'";
const MACHINE = "(COALESCE(cs.answering_machine,s.answering_machine)='Y' OR l.status IN ('A','AA','AM','AL'))";
const SEC = (col) => `SUM(IF(${col}>65000,0,${col}))`;

async function period(args) {
  const [[{ today }]] = await dbRead.query('SELECT DATE_FORMAT(CURDATE(), "%Y-%m-%d") AS today');
  const from = args.date_from || today;
  const to = args.date_to || from;
  return { from: `${from} 00:00:00`, to: `${to} 23:59:59`, label: from === to ? from : `${from} to ${to}` };
}

const REPORTS = [
  {
    name: 'report_campaign_performance',
    desc: 'Outbound performance per campaign for a date range: calls, answered (human), drops, drop % of calls, drop % of answered (VICIdial/FCC style), sales, machines, no answer, busy, unique leads, average answered call length.',
    schema: { ...range, campaign_id: z.string().optional() },
    sql: (a) => [
      `SELECT IF(l.campaign_id='','(no campaign)',l.campaign_id) AS campaign_id, COUNT(*) AS calls,
        SUM(${ANSWERED}) AS answered,
        SUM(l.status IN ${DROPS}) AS drops,
        ROUND(100*SUM(l.status IN ${DROPS})/NULLIF(COUNT(*),0),2) AS drop_pct_of_calls,
        ROUND(100*SUM(l.status IN ${DROPS})/NULLIF(SUM(${ANSWERED}),0),2) AS drop_pct_of_answered,
        SUM(${SALE}) AS sales,
        ROUND(100*SUM(${SALE})/NULLIF(SUM(${ANSWERED}),0),2) AS sale_pct_of_answered,
        SUM(${MACHINE}) AS machines, SUM(l.status IN ('NA','N')) AS no_answer, SUM(l.status IN ('B','AB')) AS busy,
        COUNT(DISTINCT l.lead_id) AS unique_leads,
        SEC_TO_TIME(ROUND(AVG(CASE WHEN ${ANSWERED} THEN l.length_in_sec END))) AS avg_answered_length
      FROM vicidial_log l ${STATUS_JOIN('l')}
      WHERE l.call_date BETWEEN ? AND ? ${a.campaign_id ? 'AND l.campaign_id=?' : ''}
      GROUP BY l.campaign_id ORDER BY calls DESC`,
      a.campaign_id ? [a.p.from, a.p.to, a.campaign_id] : [a.p.from, a.p.to],
    ],
  },
  {
    name: 'report_agent_performance',
    desc: 'Per-agent performance for a date range: calls handled, sales, talk/pause/wait/dispo/dead time, login time, average handle time, plus outbound and inbound call counts. Filter by campaign or user.',
    schema: { ...range, campaign_id: z.string().optional(), user: z.string().optional(), user_group: z.string().optional() },
    sql: (a) => {
      const where = ['a.event_time BETWEEN ? AND ?'];
      const params = [a.p.from, a.p.to];
      if (a.campaign_id) { where.push('a.campaign_id=?'); params.push(a.campaign_id); }
      if (a.user) { where.push('a.user=?'); params.push(a.user); }
      if (a.user_group) { where.push('a.user_group=?'); params.push(a.user_group); }
      return [
        `SELECT a.user, u.full_name, a.user_group,
          SUM(a.lead_id>0) AS calls,
          SUM(a.lead_id>0 AND ${SALE}) AS sales,
          SEC_TO_TIME(${SEC('a.talk_sec')} - ${SEC('a.dead_sec')}) AS talk_time,
          SEC_TO_TIME(${SEC('a.pause_sec')}) AS pause_time,
          SEC_TO_TIME(${SEC('a.wait_sec')}) AS wait_time,
          SEC_TO_TIME(${SEC('a.dispo_sec')}) AS dispo_time,
          SEC_TO_TIME(${SEC('a.dead_sec')}) AS dead_time,
          SEC_TO_TIME(${SEC('a.talk_sec')} + ${SEC('a.pause_sec')} + ${SEC('a.wait_sec')} + ${SEC('a.dispo_sec')}) AS login_time,
          SEC_TO_TIME(ROUND((${SEC('a.talk_sec')} + ${SEC('a.dispo_sec')})/NULLIF(SUM(a.lead_id>0),0))) AS avg_handle_time,
          (SELECT COUNT(*) FROM vicidial_log o WHERE o.user=a.user AND o.call_date BETWEEN ? AND ?) AS outbound_calls,
          (SELECT COUNT(*) FROM vicidial_closer_log c WHERE c.user=a.user AND c.call_date BETWEEN ? AND ?) AS inbound_calls
        FROM vicidial_agent_log a
        LEFT JOIN vicidial_users u ON u.user=a.user
        ${STATUS_JOIN('a')}
        WHERE ${where.join(' AND ')}
        GROUP BY a.user, u.full_name, a.user_group ORDER BY calls DESC`,
        [a.p.from, a.p.to, a.p.from, a.p.to, ...params],
      ];
    },
  },
  {
    name: 'report_dispositions',
    desc: 'Call disposition (status) breakdown with counts and percentages for a date range. Filter by campaign or user.',
    schema: { ...range, campaign_id: z.string().optional(), user: z.string().optional() },
    sql: (a) => {
      const where = ['l.call_date BETWEEN ? AND ?'];
      const params = [a.p.from, a.p.to];
      if (a.campaign_id) { where.push('l.campaign_id=?'); params.push(a.campaign_id); }
      if (a.user) { where.push('l.user=?'); params.push(a.user); }
      return [
        `SELECT l.status, COALESCE(cs.status_name,s.status_name,'') AS status_name, COUNT(*) AS calls,
          ROUND(100*COUNT(*)/SUM(COUNT(*)) OVER (),2) AS pct,
          IF(${ANSWERED},'Y','N') AS human_answered, IF(${SALE},'Y','N') AS sale
        FROM vicidial_log l ${STATUS_JOIN('l')}
        WHERE ${where.join(' AND ')}
        GROUP BY l.status, status_name, human_answered, sale ORDER BY calls DESC`,
        params,
      ];
    },
  },
  {
    name: 'report_hourly',
    desc: 'Calls, answered, drops and drop % per hour of day for a date range. Use to find the busiest hours and when drops happen.',
    schema: { ...range, campaign_id: z.string().optional() },
    sql: (a) => [
      `SELECT LPAD(HOUR(l.call_date),2,'0') AS hour, COUNT(*) AS calls, SUM(${ANSWERED}) AS answered,
        SUM(l.status IN ${DROPS}) AS drops,
        ROUND(100*SUM(l.status IN ${DROPS})/NULLIF(SUM(${ANSWERED}),0),2) AS drop_pct_of_answered,
        SUM(${SALE}) AS sales
      FROM vicidial_log l ${STATUS_JOIN('l')}
      WHERE l.call_date BETWEEN ? AND ? ${a.campaign_id ? 'AND l.campaign_id=?' : ''}
      GROUP BY hour ORDER BY hour`,
      a.campaign_id ? [a.p.from, a.p.to, a.campaign_id] : [a.p.from, a.p.to],
    ],
  },
  {
    name: 'report_daily_trend',
    desc: 'Day-by-day calls, answered, drops, drop % and sales for a date range.',
    schema: { ...range, campaign_id: z.string().optional() },
    sql: (a) => [
      `SELECT DATE(l.call_date) AS day, COUNT(*) AS calls, SUM(${ANSWERED}) AS answered,
        SUM(l.status IN ${DROPS}) AS drops,
        ROUND(100*SUM(l.status IN ${DROPS})/NULLIF(SUM(${ANSWERED}),0),2) AS drop_pct_of_answered,
        SUM(${SALE}) AS sales, COUNT(DISTINCT IF(l.user IN ('VDAD','VDCL',''),NULL,l.user)) AS agents
      FROM vicidial_log l ${STATUS_JOIN('l')}
      WHERE l.call_date BETWEEN ? AND ? ${a.campaign_id ? 'AND l.campaign_id=?' : ''}
      GROUP BY day ORDER BY day`,
      a.campaign_id ? [a.p.from, a.p.to, a.campaign_id] : [a.p.from, a.p.to],
    ],
  },
  {
    name: 'report_inbound_performance',
    desc: 'Inbound queue performance per in-group: calls, answered, abandoned/dropped, abandon %, average and max queue wait, service level within N seconds.',
    schema: { ...range, group_id: z.string().optional(), service_level_seconds: z.number().int().min(1).max(600).optional() },
    sql: (a) => [
      `SELECT c.campaign_id AS group_id, COUNT(*) AS calls,
        SUM(c.status NOT IN ${IN_DROPS} AND c.user NOT IN ('VDCL','')) AS answered,
        SUM(c.status IN ${IN_DROPS}) AS dropped,
        ROUND(100*SUM(c.status IN ${IN_DROPS})/NULLIF(COUNT(*),0),2) AS abandon_pct,
        ROUND(AVG(c.queue_seconds)) AS avg_queue_sec, ROUND(MAX(c.queue_seconds)) AS max_queue_sec,
        ROUND(100*SUM(c.queue_seconds<=? AND c.status NOT IN ${IN_DROPS})/NULLIF(COUNT(*),0),2) AS service_level_pct,
        SEC_TO_TIME(ROUND(AVG(CASE WHEN c.status NOT IN ${IN_DROPS} THEN c.length_in_sec END))) AS avg_talk_length
      FROM vicidial_closer_log c
      WHERE c.call_date BETWEEN ? AND ? ${a.group_id ? 'AND c.campaign_id=?' : ''}
      GROUP BY c.campaign_id ORDER BY calls DESC`,
      [a.service_level_seconds || 20, a.p.from, a.p.to, ...(a.group_id ? [a.group_id] : [])],
    ],
  },
  {
    name: 'report_pause_codes',
    desc: 'Pause time per agent and pause code (break, lunch, etc.) for a date range.',
    schema: { ...range, user: z.string().optional(), campaign_id: z.string().optional() },
    sql: (a) => {
      const where = ['a.event_time BETWEEN ? AND ?', 'a.pause_sec>0', 'a.pause_sec<65000'];
      const params = [a.p.from, a.p.to];
      if (a.user) { where.push('a.user=?'); params.push(a.user); }
      if (a.campaign_id) { where.push('a.campaign_id=?'); params.push(a.campaign_id); }
      return [
        `SELECT a.user, u.full_name, IF(a.sub_status IS NULL OR a.sub_status='','(none)',a.sub_status) AS pause_code,
          COUNT(*) AS pauses, SEC_TO_TIME(SUM(a.pause_sec)) AS pause_time
        FROM vicidial_agent_log a LEFT JOIN vicidial_users u ON u.user=a.user
        WHERE ${where.join(' AND ')}
        GROUP BY a.user, u.full_name, pause_code ORDER BY a.user, SUM(a.pause_sec) DESC`,
        params,
      ];
    },
  },
  {
    name: 'report_live_overview',
    desc: 'Right now, per campaign: agents logged in, in call, paused, ready; calls waiting; leads in hopper; and today calls, answers, drops and drop % from VICIdial live stats.',
    schema: {},
    sql: () => [
      `SELECT c.campaign_id, c.campaign_name, c.active, c.dial_method, c.auto_dial_level,
        (SELECT COUNT(*) FROM vicidial_live_agents la WHERE la.campaign_id=c.campaign_id) AS agents_logged_in,
        (SELECT COUNT(*) FROM vicidial_live_agents la WHERE la.campaign_id=c.campaign_id AND la.status IN ('INCALL','QUEUE','3-WAY','PARK')) AS agents_in_call,
        (SELECT COUNT(*) FROM vicidial_live_agents la WHERE la.campaign_id=c.campaign_id AND la.status='PAUSED') AS agents_paused,
        (SELECT COUNT(*) FROM vicidial_live_agents la WHERE la.campaign_id=c.campaign_id AND la.status IN ('READY','CLOSER')) AS agents_ready,
        (SELECT COUNT(*) FROM vicidial_auto_calls ac WHERE ac.campaign_id=c.campaign_id AND ac.status='LIVE') AS calls_waiting,
        (SELECT COUNT(*) FROM vicidial_hopper h WHERE h.campaign_id=c.campaign_id AND h.status='READY') AS hopper_leads,
        st.calls_today, st.answers_today, st.drops_today, st.drops_answers_today_pct AS drop_pct_of_answered_today
      FROM vicidial_campaigns c LEFT JOIN vicidial_campaign_stats st ON st.campaign_id=c.campaign_id
      ORDER BY c.active DESC, agents_logged_in DESC, c.campaign_id`,
      [],
    ],
  },
  {
    name: 'report_lists_overview',
    desc: 'All lists with campaign, active flag, total leads, NEW (never called) leads, leads not yet called since last reset, and last call date. Filter by campaign.',
    schema: { campaign_id: z.string().optional() },
    sql: (a) => [
      `SELECT vl.list_id, vl.list_name, vl.campaign_id, vl.active,
        COUNT(l.lead_id) AS total_leads,
        SUM(l.status='NEW') AS new_leads,
        SUM(l.called_since_last_reset='N') AS not_called_since_reset,
        SUM(l.status IN ('DNC','DNCL','DNCC')) AS dnc_leads,
        vl.list_lastcalldate AS last_call_date
      FROM vicidial_lists vl LEFT JOIN vicidial_list l ON l.list_id=vl.list_id
      ${a.campaign_id ? 'WHERE vl.campaign_id=?' : ''}
      GROUP BY vl.list_id, vl.list_name, vl.campaign_id, vl.active, vl.list_lastcalldate
      ORDER BY vl.active DESC, vl.list_id`,
      a.campaign_id ? [a.campaign_id] : [],
    ],
  },
  {
    name: 'report_list_status',
    desc: 'Lead status breakdown of one list (or all lists of a campaign): status, name, leads, percent, and how many times they were called on average.',
    schema: { list_id: z.string().regex(/^\d{1,14}$/).optional(), campaign_id: z.string().optional() },
    check: (a) => (!a.list_id && !a.campaign_id ? 'list_id or campaign_id is required' : null),
    sql: (a) => [
      `SELECT l.status, COALESCE(s.status_name,'') AS status_name, COUNT(*) AS leads,
        ROUND(100*COUNT(*)/SUM(COUNT(*)) OVER (),2) AS pct, ROUND(AVG(l.called_count),1) AS avg_called_count
      FROM vicidial_list l LEFT JOIN vicidial_statuses s ON s.status=l.status
      WHERE ${a.list_id ? 'l.list_id=?' : 'l.list_id IN (SELECT list_id FROM vicidial_lists WHERE campaign_id=?)'}
      GROUP BY l.status, status_name ORDER BY leads DESC`,
      [a.list_id || a.campaign_id],
    ],
  },
  {
    name: 'report_agent_hourly_calls',
    desc: 'Calls handled per agent per hour for one day: who was productive when.',
    schema: { date: date.optional().describe('YYYY-MM-DD, default today'), campaign_id: z.string().optional() },
    sql: (a) => {
      const p = a.day;
      return [
        `SELECT a.user, u.full_name, LPAD(HOUR(a.event_time),2,'0') AS hour, SUM(a.lead_id>0) AS calls,
          SEC_TO_TIME(${SEC('a.talk_sec')}) AS talk_time
        FROM vicidial_agent_log a LEFT JOIN vicidial_users u ON u.user=a.user
        WHERE a.event_time BETWEEN ? AND ? ${a.campaign_id ? 'AND a.campaign_id=?' : ''}
        GROUP BY a.user, u.full_name, hour HAVING calls>0 ORDER BY a.user, hour`,
        a.campaign_id ? [p.from, p.to, a.campaign_id] : [p.from, p.to],
      ];
    },
  },
];

const QUERY_TABLES = new Set([
  'vicidial_log', 'vicidial_closer_log', 'vicidial_agent_log', 'vicidial_list', 'vicidial_lists', 'vicidial_campaigns',
  'vicidial_campaign_stats', 'vicidial_campaign_statuses', 'vicidial_statuses', 'vicidial_users', 'vicidial_user_groups',
  'vicidial_inbound_groups', 'vicidial_live_agents', 'vicidial_auto_calls', 'vicidial_hopper', 'vicidial_callbacks',
  'vicidial_pause_codes', 'vicidial_lead_recycle', 'vicidial_inbound_dids', 'vicidial_dnc', 'vicidial_campaign_dnc',
  'vicidial_user_log', 'recording_log', 'vicidial_carrier_log', 'vicidial_admin_log', 'vicidial_call_times',
  'vicidial_scripts', 'vicidial_lead_filters', 'vicidial_xfer_presets', 'vicidial_campaign_agents', 'vicidial_dial_log',
]);

export function registerReportTools(server) {
  for (const r of REPORTS) {
    server.registerTool(
      `vici_${r.name}`,
      { title: `VICIdial report: ${r.name}`, description: r.desc, inputSchema: r.schema, annotations: { readOnlyHint: true } },
      async (args) => {
        const problem = r.check?.(args);
        if (problem) return reply(`ERROR: ${r.name} MISSING FIELD - ${problem}`, true);
        const p = await period(args);
        const day = await period({ date_from: args.date });
        const [sql, params] = r.sql({ ...args, p, day });
        try {
          const [rows] = await dbRead.query(sql, params);
          return reply(toTable(rows, `NOTICE: ${r.name} no records found - ${p.label}`));
        } catch (err) {
          return reply(`ERROR: ${r.name} DATABASE ERROR - ${err.message}`, true);
        }
      }
    );
  }

  server.registerTool(
    'vici_db_query',
    {
      title: 'VICIdial read-only database query',
      description:
        'Run ONE read-only SELECT on the VICIdial database for questions no other tool answers. Only these tables are allowed: ' +
        [...QUERY_TABLES].join(', ') +
        '. Password and secret columns are never returned. Max 500 rows. Prefer the vici_report_ tools when they fit.',
      inputSchema: { sql: z.string().min(10).max(4000).describe('A single SELECT statement, no semicolons') },
      annotations: { readOnlyHint: true },
    },
    async ({ sql }) => {
      const text = sql.trim();
      if (!/^(select|with)\s/i.test(text) || /;/.test(text)) return reply('ERROR: db_query ONLY ONE SELECT STATEMENT IS ALLOWED, WITHOUT SEMICOLONS', true);
      if (/\b(insert|update|delete|replace|drop|alter|create|truncate|grant|revoke|lock|unlock|call|handler|load_file|into\s+(out|dump)file|sleep|benchmark)\b/i.test(text))
        return reply('ERROR: db_query ONLY READ-ONLY SELECT QUERIES ARE ALLOWED', true);
      const tables = [...text.matchAll(/\b(?:from|join)\s+`?([a-z0-9_]+)`?/gi)].map((m) => m[1].toLowerCase());
      const blocked = tables.filter((t) => !QUERY_TABLES.has(t));
      if (blocked.length) return reply(`ERROR: db_query TABLE NOT ALLOWED - ${[...new Set(blocked)].join(', ')}`, true);
      if (/\bpass(word)?\b|phone_pass|pass_hash|conf_secret|registration_password/i.test(text) || /\*\s*from\s+`?vicidial_users\b/i.test(text))
        return reply('ERROR: db_query PASSWORD COLUMNS CANNOT BE QUERIED - select named columns from vicidial_users', true);
      try {
        const [rows] = await dbRead.query({ sql: `SELECT * FROM (${text}) AS q LIMIT 500`, timeout: 20000 });
        const safe = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLUMN.test(k))));
        return reply(toTable(safe));
      } catch (err) {
        return reply(`ERROR: db_query DATABASE ERROR - ${err.message}`, true);
      }
    }
  );
}