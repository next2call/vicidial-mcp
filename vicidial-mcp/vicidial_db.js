import mysql from 'mysql2/promise';

export const dbRead = mysql.createPool({
  host: process.env.VICI_DB_HOST,
  port: Number(process.env.VICI_DB_PORT || 3306),
  user: process.env.VICI_DB_RO_USER,
  password: process.env.VICI_DB_RO_PASS,
  database: process.env.VICI_DB_NAME || 'asterisk',
  connectionLimit: 4,
  dateStrings: true,
});

export const dbWrite = mysql.createPool({
  host: process.env.VICI_DB_HOST,
  port: Number(process.env.VICI_DB_PORT || 3306),
  user: process.env.VICI_DB_RW_USER,
  password: process.env.VICI_DB_RW_PASS,
  database: process.env.VICI_DB_NAME || 'asterisk',
  connectionLimit: 2,
  dateStrings: true,
});

export const SECRET_COLUMN = /(^|_)(pass|password|pw|secret|hash|token|api_key|apikey|conf_secret)($|_)/i;

export function toTable(rows, emptyMessage = 'NOTICE: no records found for these filters') {
  if (!rows.length) return emptyMessage;
  const header = Object.keys(rows[0]);
  const clean = (v) => (v === null || v === undefined ? '' : String(v).replace(/[|\r\n]+/g, ' ').trim());
  return [header.join('|'), ...rows.map((r) => header.map((h) => clean(r[h])).join('|'))].join('\n');
}

export function reply(text, isError = false) {
  return { content: [{ type: 'text', text }], isError };
}

export async function adminLog(section, type, recordId, code, sql, notes = '') {
  await dbWrite.query(
    'INSERT INTO vicidial_admin_log SET event_date=NOW(), user=?, ip_address=?, event_section=?, event_type=?, record_id=?, event_code=?, event_sql=?, event_notes=?',
    [process.env.VICI_ADMIN_USER || 'AIBOT', 'AI-BOT', section, type, String(recordId), code, sql.slice(0, 60000), notes.slice(0, 255)]
  );
}
