import { z } from 'zod';
import { dbRead, dbWrite, toTable, reply, adminLog, SECRET_COLUMN } from './vicidial_db.js';

const YN = z.enum(['Y', 'N']);
const campaign_id = z.string().regex(/^[A-Za-z0-9_]{2,8}$/, '2-8 letters, digits or underscore').describe('Campaign ID');
const confirm = { confirm: z.enum(['YES']).optional().describe('Set to YES only after the user explicitly confirmed this exact action in chat') };

const protectedUsers = () => new Set([process.env.VICI_API_USER, process.env.VICI_ADMIN_USER, 'VDAD', 'VDCL'].filter(Boolean));

const ADMIN_ACTIONS = [
  {
    name: 'admin_add_campaign',
    desc: 'Create a NEW campaign (the API cannot do this). Starts inactive unless active=Y. Tip: copying an existing campaign with admin_copy_campaign keeps all its dialing settings, statuses and pause codes.',
    add: 21,
    schema: {
      campaign_id,
      campaign_name: z.string().min(6).max(40).describe('6-40 characters'),
      campaign_description: z.string().max(255).optional(),
      active: YN.optional(),
      user_group: z.string().optional().describe('Admin user group that can see it, default ---ALL---'),
      hopper_level: z.number().int().min(1).max(2000).optional(),
      auto_dial_level: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).optional().describe('e.g. 1.0'),
      next_agent_call: z.enum(['random', 'oldest_call_start', 'oldest_call_finish', 'campaign_rank', 'overall_user_level', 'fewest_calls', 'longest_wait_time', 'campaign_grade_random', 'ring_all']).optional(),
      local_call_time: z.string().optional().describe('Existing call time ID, default 9am-9pm'),
      allow_closers: YN.optional(),
      script_id: z.string().optional(),
    },
    defaults: { active: 'N', user_group: '---ALL---', hopper_level: 100, auto_dial_level: '1.0', next_agent_call: 'longest_wait_time', local_call_time: '9am-9pm', allow_closers: 'Y', get_call_launch: 'NONE', script_id: '' },
    verify: (a) => ['SELECT campaign_id, campaign_name, active, dial_method, local_call_time FROM vicidial_campaigns WHERE campaign_id=?', [a.campaign_id]],
    expect: 'exists',
  },
  {
    name: 'admin_copy_campaign',
    desc: 'Create a new campaign as a full copy of an existing one (settings, statuses, hotkeys, lead recycle, pause codes, presets).',
    add: 20,
    schema: { source_campaign_id: campaign_id.describe('Existing campaign to copy'), campaign_id: campaign_id.describe('New campaign ID'), campaign_name: z.string().min(6).max(40) },
    verify: (a) => ['SELECT campaign_id, campaign_name, active, dial_method FROM vicidial_campaigns WHERE campaign_id=?', [a.campaign_id]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_campaign',
    desc: 'Permanently delete a campaign and its statuses, hotkeys, recycle rules, pause codes and stats. Lists and leads are NOT deleted.',
    add: 61,
    schema: { campaign_id, ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    verify: (a) => ['SELECT campaign_id FROM vicidial_campaigns WHERE campaign_id=?', [a.campaign_id]],
    expect: 'missing',
  },
  {
    name: 'admin_logout_campaign_agents',
    desc: 'Force log out ALL agents currently logged in to a campaign.',
    add: 62,
    schema: { campaign_id, ...confirm },
    danger: true,
    verify: (a) => ['SELECT user, status FROM vicidial_live_agents WHERE campaign_id=?', [a.campaign_id]],
    expect: 'missing',
  },
  {
    name: 'admin_delete_user',
    desc: 'Permanently delete a user (also removes campaign and in-group ranks). To only block login, use update_user with active=N instead.',
    add: 6,
    schema: { user: z.string().min(2).max(20), ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    guard: (a) => (protectedUsers().has(a.user) ? `user ${a.user} is a system or bot user and cannot be deleted` : null),
    verify: (a) => ['SELECT user FROM vicidial_users WHERE user=?', [a.user]],
    expect: 'missing',
  },
  {
    name: 'admin_add_user_group',
    desc: 'Create a user group. Then use admin_set_user_group_campaigns to choose which campaigns its agents may log in to.',
    add: 211111,
    schema: { user_group: z.string().regex(/^[A-Za-z0-9_]{2,20}$/), group_name: z.string().min(2).max(40) },
    verify: (a) => ['SELECT user_group, group_name, allowed_campaigns FROM vicidial_user_groups WHERE user_group=?', [a.user_group]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_user_group',
    desc: 'Permanently delete a user group. Move its users to another group first.',
    add: 611111,
    schema: { user_group: z.string().min(2).max(20), ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    verify: (a) => ['SELECT user_group FROM vicidial_user_groups WHERE user_group=?', [a.user_group]],
    expect: 'missing',
  },
  {
    name: 'admin_add_ingroup',
    desc: 'Create an inbound group (queue).',
    add: 2111,
    schema: {
      group_id: z.string().regex(/^[A-Za-z0-9_]{2,20}$/),
      group_name: z.string().min(2).max(30),
      group_color: z.string().min(2).max(20).optional().describe('Color name or #hex, default white'),
      active: YN.optional(),
      user_group: z.string().optional(),
      next_agent_call: z.enum(['random', 'oldest_call_start', 'oldest_call_finish', 'overall_user_level', 'inbound_group_rank', 'campaign_rank', 'fewest_calls', 'fewest_calls_campaign', 'longest_wait_time', 'ring_all']).optional(),
    },
    defaults: { group_color: 'white', active: 'Y', user_group: '---ALL---', next_agent_call: 'longest_wait_time', get_call_launch: 'NONE', fronter_display: 'Y', script_id: '' },
    verify: (a) => ['SELECT group_id, group_name, active FROM vicidial_inbound_groups WHERE group_id=?', [a.group_id]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_ingroup',
    desc: 'Permanently delete an inbound group.',
    add: 6111,
    schema: { group_id: z.string().min(2).max(20), ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    verify: (a) => ['SELECT group_id FROM vicidial_inbound_groups WHERE group_id=?', [a.group_id]],
    expect: 'missing',
  },
  {
    name: 'admin_add_campaign_status',
    desc: 'Add a custom disposition status to a campaign (shown to agents after a call).',
    add: 22,
    schema: {
      campaign_id,
      status_id: z.string().regex(/^[A-Za-z0-9]{1,6}$/, '1-6 letters or digits'),
      status_name: z.string().min(2).max(30),
      selectable: YN.optional().describe('Agents can choose it, default Y'),
      human_answered: YN.optional().describe('Counts as answered by a person, default Y'),
      sale: YN.optional(),
      dnc: YN.optional(),
      customer_contact: YN.optional(),
      not_interested: YN.optional(),
      unworkable: YN.optional(),
      scheduled_callback: YN.optional(),
      completed: YN.optional(),
      answering_machine: YN.optional(),
    },
    defaults: { selectable: 'Y', human_answered: 'Y', sale: 'N', dnc: 'N', customer_contact: 'Y', not_interested: 'N', unworkable: 'N', scheduled_callback: 'N', completed: 'N', answering_machine: 'N', category: 'UNDEFINED', min_sec: 0, max_sec: 0 },
    verify: (a) => ['SELECT campaign_id, status, status_name, selectable, human_answered, sale FROM vicidial_campaign_statuses WHERE campaign_id=? AND status=?', [a.campaign_id, a.status_id]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_campaign_status',
    desc: 'Remove a custom disposition status from a campaign.',
    add: 42,
    schema: { campaign_id, status: z.string().min(1).max(6), ...confirm },
    danger: true,
    fixed: { stage: 'delete', CoNfIrM: 'YES' },
    verify: (a) => ['SELECT status FROM vicidial_campaign_statuses WHERE campaign_id=? AND status=?', [a.campaign_id, a.status]],
    expect: 'missing',
  },
  {
    name: 'admin_add_pause_code',
    desc: 'Add an agent pause code (e.g. BREAK, LUNCH, MEET) to a campaign.',
    add: 27,
    schema: {
      campaign_id,
      pause_code: z.string().regex(/^[A-Za-z0-9]{1,6}$/),
      pause_code_name: z.string().min(2).max(30),
      billable: z.enum(['NO', 'YES', 'HALF']).optional(),
      time_limit: z.number().int().min(0).max(65000).optional().describe('Seconds, 65000 = no limit'),
      require_mgr_approval: YN.optional(),
    },
    defaults: { billable: 'NO', time_limit: 65000, require_mgr_approval: 'N' },
    verify: (a) => ['SELECT campaign_id, pause_code, pause_code_name, billable FROM vicidial_pause_codes WHERE campaign_id=? AND pause_code=?', [a.campaign_id, a.pause_code]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_pause_code',
    desc: 'Remove an agent pause code from a campaign.',
    add: 67,
    schema: { campaign_id, pause_code: z.string().min(1).max(6), ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    verify: (a) => ['SELECT pause_code FROM vicidial_pause_codes WHERE campaign_id=? AND pause_code=?', [a.campaign_id, a.pause_code]],
    expect: 'missing',
  },
  {
    name: 'admin_add_lead_recycle',
    desc: 'Auto-recall leads with a status (e.g. NA, B) after a delay, up to a maximum number of attempts.',
    add: 25,
    schema: {
      campaign_id,
      status: z.string().regex(/^[A-Za-z0-9]{1,6}$/),
      attempt_delay: z.number().int().min(120).max(43199).describe('Seconds between attempts, 120 to 43199'),
      attempt_maximum: z.number().int().min(1).max(10),
      active: YN.optional(),
    },
    defaults: { active: 'Y' },
    verify: (a) => ['SELECT campaign_id, status, attempt_delay, attempt_maximum, active FROM vicidial_lead_recycle WHERE campaign_id=? AND status=?', [a.campaign_id, a.status]],
    expect: 'exists',
  },
  {
    name: 'admin_delete_lead_recycle',
    desc: 'Remove a lead recycle rule from a campaign.',
    add: 65,
    schema: { campaign_id, status: z.string().min(1).max(6), ...confirm },
    danger: true,
    fixed: { CoNfIrM: 'YES' },
    verify: (a) => ['SELECT status FROM vicidial_lead_recycle WHERE campaign_id=? AND status=?', [a.campaign_id, a.status]],
    expect: 'missing',
  },
];

const RECORD_TYPES = {
  campaign: { table: 'vicidial_campaigns', key: 'campaign_id', section: 'CAMPAIGNS', touch: 'campaign_changedate' },
  list: { table: 'vicidial_lists', key: 'list_id', section: 'LISTS', touch: 'list_changedate' },
  user: { table: 'vicidial_users', key: 'user', section: 'USERS' },
  user_group: { table: 'vicidial_user_groups', key: 'user_group', section: 'USERGROUPS' },
  ingroup: { table: 'vicidial_inbound_groups', key: 'group_id', section: 'INGROUPS' },
  did: { table: 'vicidial_inbound_dids', key: 'did_pattern', section: 'DIDS' },
  call_time: { table: 'vicidial_call_times', key: 'call_time_id', section: 'CALLTIMES' },
  script: { table: 'vicidial_scripts', key: 'script_id', section: 'SCRIPTS' },
};
const NOT_EDITABLE = /(^user_id$|^did_id$|changedate$|logindate$|calldate$|_epoch$)/i;
const schemaCache = new Map();

async function columnsOf(table) {
  if (!schemaCache.has(table)) {
    const [cols] = await dbRead.query(
      'SELECT COLUMN_NAME AS name, DATA_TYPE AS type, COLUMN_TYPE AS full, CHARACTER_MAXIMUM_LENGTH AS len FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',
      [table]
    );
    schemaCache.set(table, new Map(cols.map((c) => [c.name, c])));
  }
  return schemaCache.get(table);
}

function checkValue(col, value) {
  const v = String(value);
  if (col.type === 'enum') {
    const options = [...col.full.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
    return options.includes(v) ? null : `must be one of: ${options.join(', ')}`;
  }
  if (/int$/.test(col.type)) return /^-?\d+$/.test(v) ? null : 'must be a whole number';
  if (/^(decimal|float|double)$/.test(col.type)) return /^-?\d+(\.\d+)?$/.test(v) ? null : 'must be a number';
  if (col.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? null : 'must be YYYY-MM-DD';
  if (/^(datetime|timestamp)$/.test(col.type)) return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? null : 'must be YYYY-MM-DD HH:MM:SS';
  if (col.len && v.length > col.len) return `must be at most ${col.len} characters`;
  return null;
}

export function registerAdminTools(server) {
  for (const action of ADMIN_ACTIONS) {
    server.registerTool(
      `vici_${action.name}`,
      {
        title: `VICIdial admin: ${action.name}`,
        description: `${action.desc} (runs the VICIdial admin screen action, exactly like a manager clicking it)`,
        inputSchema: action.schema,
        annotations: { readOnlyHint: false, destructiveHint: Boolean(action.danger) },
      },
      async (args) => {
        const blocked = action.guard?.(args);
        if (blocked) return reply(`ERROR: ${action.name} NOT ALLOWED - ${blocked}`, true);
        if (action.danger && args.confirm !== 'YES') {
          return reply(`CONFIRMATION REQUIRED: ${action.name} changes or deletes live data. Describe exactly what will happen, ask the user to confirm, then call again with confirm=YES.`, true);
        }

        const [checkSql, checkParams] = action.verify(args);
        const [before] = await dbRead.query(checkSql, checkParams);
        if (action.expect === 'exists' && before.length) {
          return reply(`ERROR: ${action.name} ALREADY EXISTS - nothing was changed\n${toTable(before)}`, true);
        }
        if (action.expect === 'missing' && !before.length) {
          return reply(`ERROR: ${action.name} NOT FOUND - nothing to remove`, true);
        }

        const { confirm: _c, ...input } = args;
        const form = new URLSearchParams({ ADD: String(action.add) });
        for (const [k, v] of Object.entries({ ...action.defaults, ...input, ...action.fixed })) {
          if (v !== undefined && v !== null) form.set(k, String(v));
        }

        let html = '';
        try {
          const res = await fetch(process.env.VICI_ADMIN_URL, {
            method: 'POST',
            headers: {
              Authorization: 'Basic ' + Buffer.from(`${process.env.VICI_ADMIN_USER}:${process.env.VICI_ADMIN_PASS}`).toString('base64'),
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: form,
            signal: AbortSignal.timeout(60000),
          });
          html = await res.text();
          if (res.status === 401) return reply('ERROR: admin LOGIN FAILED - check VICI_ADMIN_USER and VICI_ADMIN_PASS', true);
        } catch (err) {
          return reply(`ERROR: ${action.name} could not reach the VICIdial admin page - ${err.message}`, true);
        }

        const text = html
          .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
          .replace(/<[^>]+>/g, '\n')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        if (text.some((l) => /do not have permission to be here|required to change your password/i.test(l))) {
          return reply(`ERROR: ${action.name} ADMIN USER NOT ALLOWED - ${text.find((l) => /permission|password/i.test(l)).slice(0, 200)}`, true);
        }
        const messages = text
          .filter((l) => l.length < 300 && /\b(ADDED|COPIED|DELETED|DELETION COMPLETED|REMOVED|LOGGED OUT|NOT FOUND|NOT ADDED|NOT DELETED|NOT LOGGED|Please go back|must be|permission)\b/.test(l))
          .filter((l) => !/^(DNC|DNCC|DNCL)\b/.test(l))
          .slice(0, 6);

        const [rows] = await dbRead.query(checkSql, checkParams);
        const ok = action.expect === 'exists' ? rows.length > 0 : rows.length === 0;
        console.log(JSON.stringify({ at: new Date().toISOString(), tool: action.name, args: input, ok, messages }));

        const lines = [ok ? `SUCCESS: ${action.name} DONE AND VERIFIED IN DATABASE` : `ERROR: ${action.name} NOT DONE - the database does not show the change`];
        for (const m of messages) lines.push(`${/NOT |Please go back|must be|permission/.test(m) ? 'ERROR' : 'NOTICE'}: ${action.name} ${m}`);
        if (rows.length && action.expect === 'exists') lines.push(toTable(rows));
        return reply(lines.join('\n'), !ok);
      }
    );
  }

  server.registerTool(
    'vici_admin_get_settings',
    {
      title: 'VICIdial admin: get settings',
      description: 'Show the current settings of one campaign, list, user, user_group, ingroup, did, call_time or script. Use fields or search to limit the output (campaigns have 400+ settings). Passwords are never shown.',
      inputSchema: {
        record_type: z.enum(Object.keys(RECORD_TYPES)),
        record_id: z.string().min(1),
        fields: z.array(z.string()).optional().describe('Exact setting names to show'),
        search: z.string().optional().describe('Only settings whose name contains this text, e.g. drop, dial, record'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ record_type, record_id, fields, search }) => {
      const t = RECORD_TYPES[record_type];
      const cols = await columnsOf(t.table);
      const [rows] = await dbRead.query(`SELECT * FROM ${t.table} WHERE ${t.key}=? LIMIT 1`, [record_id]);
      if (!rows.length) return reply(`ERROR: get_settings ${record_type.toUpperCase()} NOT FOUND - ${record_id}`, true);
      const out = Object.entries(rows[0])
        .filter(([k]) => !SECRET_COLUMN.test(k))
        .filter(([k]) => !fields?.length || fields.includes(k))
        .filter(([k]) => !search || k.toLowerCase().includes(search.toLowerCase()))
        .map(([k, v]) => {
          const col = cols.get(k);
          const options = col?.type === 'enum' ? col.full.replace(/^enum\(|\)$/g, '').replace(/'/g, '').replace(/,/g, ' / ') : col?.full;
          return { setting: k, value: v ?? '', allowed: options || '' };
        });
      return reply(toTable(out, `NOTICE: get_settings NO MATCHING SETTINGS - ${record_type} ${record_id}`));
    }
  );

  server.registerTool(
    'vici_admin_update_settings',
    {
      title: 'VICIdial admin: update settings',
      description:
        'Change one or more settings of a campaign, list, user, user_group, ingroup, did, call_time or script, using the exact setting (column) names from vici_admin_get_settings. ' +
        'Values are checked against the database rules (allowed options, numbers, lengths). Without confirm=YES it returns a preview of old and new values; show it to the user and ask before applying.',
      inputSchema: {
        record_type: z.enum(Object.keys(RECORD_TYPES)),
        record_id: z.string().min(1),
        settings: z.record(z.string(), z.union([z.string(), z.number()])).describe('setting name -> new value, e.g. {"drop_call_seconds": 5, "dial_method": "RATIO"}'),
        ...confirm,
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ record_type, record_id, settings, confirm: ok }) => {
      const t = RECORD_TYPES[record_type];
      const keys = Object.keys(settings || {});
      if (!keys.length) return reply('ERROR: update_settings NO SETTINGS GIVEN', true);
      if (record_type === 'user' && protectedUsers().has(record_id)) return reply(`ERROR: update_settings NOT ALLOWED - ${record_id} is a system or bot user`, true);

      const cols = await columnsOf(t.table);
      const problems = [];
      for (const k of keys) {
        const col = cols.get(k);
        if (!col) problems.push(`${k}: unknown setting for ${record_type}`);
        else if (k === t.key || SECRET_COLUMN.test(k) || NOT_EDITABLE.test(k)) problems.push(`${k}: cannot be changed with this tool`);
        else {
          const bad = checkValue(col, settings[k]);
          if (bad) problems.push(`${k}: ${bad}`);
        }
      }
      if (problems.length) return reply(`ERROR: update_settings INVALID VALUES - ${record_type} ${record_id}\nsetting|problem\n${problems.map((p) => p.replace(': ', '|')).join('\n')}`, true);

      const [rows] = await dbRead.query(`SELECT ${keys.map((k) => `\`${k}\``).join(',')} FROM ${t.table} WHERE ${t.key}=? LIMIT 1`, [record_id]);
      if (!rows.length) return reply(`ERROR: update_settings ${record_type.toUpperCase()} NOT FOUND - ${record_id}`, true);
      const changes = keys.map((k) => ({ setting: k, current_value: rows[0][k] ?? '', new_value: String(settings[k]) }));
      const real = changes.filter((c) => String(c.current_value) !== c.new_value);
      if (!real.length) return reply(`NOTICE: update_settings NOTHING TO CHANGE - all values are already set\n${toTable(changes)}`);

      if (ok !== 'YES') {
        return reply(`CONFIRMATION REQUIRED: update_settings will change ${real.length} setting(s) on ${record_type} ${record_id}. Show this to the user and call again with confirm=YES after they agree.\n${toTable(real)}`, true);
      }

      const set = real.map((c) => `\`${c.setting}\`=?`);
      if (t.touch) set.push(`\`${t.touch}\`=NOW()`);
      const sql = `UPDATE ${t.table} SET ${set.join(', ')} WHERE ${t.key}=? LIMIT 1`;
      const values = [...real.map((c) => c.new_value), record_id];
      try {
        await dbWrite.query(sql, values);
        await adminLog(t.section, 'MODIFY', record_id, `AI BOT MODIFY ${record_type.toUpperCase()}`, dbWrite.format(sql, values), real.map((c) => `${c.setting}: ${c.current_value} -> ${c.new_value}`).join(', '));
      } catch (err) {
        return reply(`ERROR: update_settings DATABASE ERROR - ${err.message}`, true);
      }
      console.log(JSON.stringify({ at: new Date().toISOString(), tool: 'update_settings', record_type, record_id, changes: real }));
      return reply(`SUCCESS: update_settings ${record_type.toUpperCase()} HAS BEEN UPDATED - ${record_id}|${real.length}\n${toTable(real)}`);
    }
  );

  server.registerTool(
    'vici_admin_set_user_group_campaigns',
    {
      title: 'VICIdial admin: allowed campaigns of a user group',
      description:
        'Control which campaigns the agents of a user group can log in to (this is how agents are assigned to campaigns in VICIdial). ' +
        'mode=add adds campaigns, remove removes them, set replaces the list. Use ALL for every campaign.',
      inputSchema: {
        user_group: z.string().min(2).max(20),
        mode: z.enum(['add', 'remove', 'set']),
        campaigns: z.array(z.string().min(2).max(8)).min(1).describe('Campaign IDs, or ["ALL"]'),
        ...confirm,
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ user_group, mode, campaigns, confirm: ok }) => {
      const [[group]] = await dbRead.query('SELECT allowed_campaigns FROM vicidial_user_groups WHERE user_group=?', [user_group]);
      if (!group) return reply(`ERROR: set_user_group_campaigns USER GROUP NOT FOUND - ${user_group}`, true);
      const current = (group.allowed_campaigns || '').trim().split(/\s+/).filter((t) => t && t !== '-');
      const wantAll = campaigns.some((c) => c.toUpperCase() === 'ALL');
      if (!wantAll) {
        const [found] = await dbRead.query('SELECT campaign_id FROM vicidial_campaigns WHERE campaign_id IN (?)', [campaigns]);
        const missing = campaigns.filter((c) => !found.some((f) => f.campaign_id.toLowerCase() === c.toLowerCase()));
        if (missing.length && mode !== 'remove') return reply(`ERROR: set_user_group_campaigns CAMPAIGN DOES NOT EXIST - ${missing.join(', ')}`, true);
      }
      let next;
      if (wantAll) next = mode === 'remove' ? current.filter((c) => c !== '-ALL-CAMPAIGNS-') : ['-ALL-CAMPAIGNS-'];
      else if (mode === 'set') next = campaigns;
      else if (mode === 'add') next = [...new Set([...current.filter((c) => c !== '-ALL-CAMPAIGNS-'), ...campaigns])];
      else next = current.filter((c) => !campaigns.includes(c));
      const value = ` ${next.join(' ')} -`;
      const change = [{ user_group, current_campaigns: current.join(' ') || '(none)', new_campaigns: next.join(' ') || '(none)' }];
      if (ok !== 'YES') return reply(`CONFIRMATION REQUIRED: set_user_group_campaigns will change which campaigns ${user_group} agents can use. Confirm with the user, then call again with confirm=YES.\n${toTable(change)}`, true);
      const sql = 'UPDATE vicidial_user_groups SET allowed_campaigns=? WHERE user_group=? LIMIT 1';
      await dbWrite.query(sql, [value, user_group]);
      await adminLog('USERGROUPS', 'MODIFY', user_group, 'AI BOT MODIFY USER GROUP CAMPAIGNS', dbWrite.format(sql, [value, user_group]));
      return reply(`SUCCESS: set_user_group_campaigns USER GROUP HAS BEEN UPDATED - ${user_group}\n${toTable(change)}`);
    }
  );
}
