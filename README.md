# MCP server for VICIdial

Run a VICIdial dialer in plain language from a web chat: create campaigns and users, change settings, upload leads, and read metrics such as drop rate and calls per agent.

An AI model (Claude, through the Anthropic API) decides which action to take. A [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server, running on a separate Ubuntu machine that **you** own, carries the action out against VICIdial and returns VICIdial's exact response.

**Nothing is installed on the VICIdial server.** The MCP server reaches VICIdial only through what VICIdial already provides: the non-agent API, the admin web interface (`admin.php`) and the MariaDB database.

## Free and open source

- Licensed under the **GNU Affero General Public License v3.0** (see [LICENSE](LICENSE)).
- No fee, no subscription, no paid tier, no hosted service. You install it on your own server and you hold every credential.
- The only running cost is the AI provider's API usage, which you pay directly to that provider with your own API key. The authors receive nothing from it.

## What it can do

| Area | Examples |
|---|---|
| Metrics | Drop % of answered and of all calls, calls and talk time per agent, dispositions, hourly and daily trends, inbound abandon % and service level, pause codes, live overview |
| Admin | Create, copy and delete campaigns; user groups; in-groups; campaign statuses; pause codes; lead recycle rules; change any setting of a campaign, list, user, group, in-group, DID, call time or script |
| API | Users, leads, lists, phones, DIDs, DNC, recordings, hopper (all 63 non-agent API functions) |
| Lead upload | CSV upload with column mapping, duplicate check and per-row results, without using AI tokens |

93 tools in total. See [Tool reference](#tool-reference).

## Tested environment

| Component | Version |
|---|---|
| VICIdial | ViciBox 11.0 (openSUSE Leap 15.5); non-agent API document dated 2026-11-02 |
| MCP server OS | Ubuntu 24.04 LTS |
| Runtime | Node.js 22 LTS, PM2 |
| AI model | Claude Haiku 5.5 (`claude-haiku-5-5`) through the Anthropic API |
| Database | MariaDB (VICIdial's own `asterisk` database) |

Testing on other VICIdial versions is very welcome: please open an issue with what worked and what didn't.

Throughout this document, `MCP_SERVER_IP` is the Ubuntu server and `VICIDIAL_SERVER_IP` is the VICIdial server. Passwords are shown as `xxx`.

---
<p align="center">
  <img src="https://next2call.com/assets/img/img2.jpeg" width="32%" alt="Screenshot 1">
  <img src="https://next2call.com/assets/img/img1.jpeg" width="32%" alt="Screenshot 2">
  <img src="https://next2call.com/assets/img/img3.jpeg" width="32%" alt="Screenshot 3">
</p>
---

## 1. Architecture

```
Browser ──HTTP 3200──▶ Web UI + AI agent (web.js) ──HTTPS──▶ Claude API
                              │
                              │ MCP Streamable HTTP, 127.0.0.1:3100, Bearer token
                              ▼
                       MCP server (server.js)
                              │
        ┌─────────────────────┼──────────────────────┐
        ▼                     ▼                      ▼
 non_agent_api.php       admin.php            MariaDB :3306
   (HTTP GET)        (HTTP POST, Basic auth)  (read-only + restricted write user)
                      ── VICIdial server ──
```

The model never holds VICIdial credentials. It can only ask the MCP server to run a named tool, and the MCP server decides how that tool reaches VICIdial.

| Component | Runs on | Role |
|---|---|---|
| Web UI (`web.js` + `public/index.html`) | MCP server, port 3200 | Browser chat, login, result cards with tables and charts, lead upload |
| AI agent (OpenAI Agents SDK + Anthropic provider) | inside `web.js` | Sends the conversation and tool list to Claude, runs the tools Claude picks, loops until Claude answers |
| MCP server (`server.js`) | MCP server, 127.0.0.1:3100 | Hosts the 93 tools, validates every input, talks to VICIdial |
| VICIdial non-agent API | VICIdial, `/vicidial/non_agent_api.php` | Users, leads, lists, phones, DIDs, DNC, reports |
| VICIdial admin interface | VICIdial, `/vicidial/admin.php` | Create, copy, delete objects the API cannot |
| VICIdial database | VICIdial, MariaDB 3306 | Metrics (read-only user) and setting changes (restricted write user) |

**Why three channels**
- **Non-agent API first:** it is VICIdial's supported interface and returns clear `SUCCESS:` / `ERROR:` messages.
- **admin.php** only to create, copy and delete objects the API does not cover (campaigns, user groups, in-groups, statuses, pause codes, recycle rules), so VICIdial performs its own side effects. Its "modify" screens are never used, because they resubmit every field and blank anything not sent.
- **Database** for metrics (read-only) and for changing individual settings (one validated `UPDATE` per change, logged to `vicidial_admin_log`).

## 2. Prerequisites

| Item | Requirement |
|---|---|
| MCP server | Ubuntu 22.04 or 24.04, 2 vCPU, 2 GB RAM, 10 GB disk, reachable from VICIdial |
| VICIdial server | Working ViciBox / VICIdial install with the non-agent API |
| Access | SSH as root to both servers; VICIdial admin login (level 9) |
| AI | An Anthropic API key from the Claude Console. A Claude chat subscription does not include API usage |
| Network | MCP server → VICIdial: TCP 80 (or 443) and 3306. Browser → MCP server: TCP 3200 |

| Port | Server | Listens on | Purpose |
|---|---|---|---|
| 3100 | MCP | 127.0.0.1 only | MCP server (never exposed) |
| 3200 | MCP | 0.0.0.0 or 127.0.0.1 | Web UI |
| 80 / 443 | VICIdial | existing web server | Non-agent API and admin.php |
| 3306 | VICIdial | MariaDB | Database, opened only for `MCP_SERVER_IP` |

## 3. Install the MCP server (Ubuntu)

All commands run as root on the MCP server.

```bash
apt update && apt upgrade -y
apt install -y curl git ca-certificates ufw mysql-client

# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v            # v22.x

# PM2 process manager
npm install -g pm2

# Get the code
git clone https://github.com/next2call/vicidial-mcp.git /opt/ai-agents/dialer-mcp
cd /opt/ai-agents/dialer-mcp
npm install
```

### Configure

```bash
cp .env.example .env
openssl rand -hex 32     # paste into MCP_TOKEN
nano .env                # fill every value (see section 6)
chmod 600 .env
```

`server.js` refuses to start and names the missing variable if one is empty.

### Run with PM2

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup              # run the command it prints, so both start after a reboot
```

If you installed somewhere other than `/opt/ai-agents/dialer-mcp`, change `cwd` in `ecosystem.config.cjs`.

### Verify

```bash
pm2 status                              # both online, restart count not climbing
curl -s http://127.0.0.1:3100/health    # {"ok":true}
curl -s http://127.0.0.1:3200/api/me    # {"loggedIn":false}
pm2 logs --lines 20 --nostream
```

Then open `http://MCP_SERVER_IP:3200` and log in with `UI_PASSWORD`.

## 4. Prepare VICIdial

VICIdial needs two VICIdial users, two database users, and network access for one IP address. No software is installed on VICIdial.

### 4.1 API user (non-agent API)

Create or reuse a level 9 user for API calls. In **Admin → Users → Modify User** set:

| Setting | Value | Why |
|---|---|---|
| User Level | 9 | Several functions need 8 or 9 (`call_dispo_report` needs 9) |
| Agent API Access | 1 | Required for every non-agent API function |
| View Reports, Modify Users, Modify Leads, Modify Lists, Modify Campaigns, Modify DIDs, AGC Admin Access | 1 | Each API function checks its own permission |
| API List Restrict | 0 | Otherwise lead uploads fail with `NOT AN ALLOWED LIST ID` |
| API Allowed Functions | `ALL_FUNCTIONS` (or a chosen list) | Limits what the bot can call |
| API Only User | 1 | This user never logs in to the web screens |

Test from the MCP server:

```bash
curl "http://VICIDIAL_SERVER_IP/vicidial/non_agent_api.php?source=test&user=APIUSER&pass=xxx&function=version"
# VERSION: 2.14-...|BUILD: ...|DATE: ...
```

### 4.2 Admin web user (admin.php)

An API-only user is refused by `admin.php`, so create a second user (for example `aibotadm`) with **Copy User** from the API user, then set:

| Setting | Value | Why |
|---|---|---|
| User Level | 9 | Needed to add and delete campaigns and user groups |
| User Group | ADMIN | Allowed campaigns `-ALL-CAMPAIGNS-` |
| API Only User | 0 | Must be allowed to use the web screens |
| Force Change Password | N | Otherwise every request lands on the password-change page |
| Delete Users / Campaigns / In-Groups / User Groups | 1 | Only if the bot should be able to delete |
| Password | strong, letters and digits | Sent as HTTP Basic auth |

Test:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -u aibotadm:xxx "http://VICIDIAL_SERVER_IP/vicidial/admin.php?ADD=10"
# 200 = login works, 401 = wrong user or password
curl -s -u aibotadm:xxx "http://VICIDIAL_SERVER_IP/vicidial/admin.php?ADD=10" \
  | grep -o -i "permission to be here\|change your password\|CAMPAIGN ID" | sort | uniq -c
# only "CAMPAIGN ID" = correct
```

### 4.3 IP whitelisting inside VICIdial (recommended)

In **Admin → IP Lists**, create a list containing `MCP_SERVER_IP`. Create a user group for the bot (for example `AIBOT`) with Allowed Campaigns `-ALL-CAMPAIGNS-`, set its **API IP List** and **Admin IP List** to the new list, and move both bot users into it. Requests with these credentials from any other address are then refused, even if a password leaks. Do not set the IP list on the shared ADMIN group, or your own managers will be locked out.

### 4.4 Database remote access

```bash
# 1. Listen on the network (edit the file that holds bind-address)
grep -rn bind-address /etc/my.cnf /etc/my.cnf.d/ 2>/dev/null
#    set: bind-address = 0.0.0.0 (or the server's own IP)
systemctl restart mariadb      # outside calling hours: the dialer pauses briefly

# 2. Firewall: allow 3306 from the MCP server only (ViciBox uses firewalld)
firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="MCP_SERVER_IP" port port="3306" protocol="tcp" accept'
firewall-cmd --reload
```

If VICIdial's web server is also firewalled, allow `MCP_SERVER_IP` on port 80 (or 443) the same way.

## 5. Database users

The same statements are in [`vicibox_grants.sql`](vicibox_grants.sql).

`aibot_ro` can read everything but change nothing. `aibot_rw` can update only nine settings tables and add rows to the admin change log. Both accept connections from `MCP_SERVER_IP` only. Run on the VICIdial server as MySQL root, after replacing the two passwords and `MCP_SERVER_IP`:

```sql
mysql <<'EOF'
CREATE USER IF NOT EXISTS 'aibot_ro'@'MCP_SERVER_IP' IDENTIFIED BY 'RO_PASSWORD';
GRANT SELECT ON asterisk.* TO 'aibot_ro'@'MCP_SERVER_IP';

CREATE USER IF NOT EXISTS 'aibot_rw'@'MCP_SERVER_IP' IDENTIFIED BY 'RW_PASSWORD';
GRANT SELECT, UPDATE ON asterisk.vicidial_campaigns      TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_lists          TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_users          TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_user_groups    TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_inbound_groups TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_inbound_dids   TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_call_times     TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_scripts        TO 'aibot_rw'@'MCP_SERVER_IP';
GRANT INSERT ON asterisk.vicidial_admin_log              TO 'aibot_rw'@'MCP_SERVER_IP';
FLUSH PRIVILEGES;
EOF
```

The write user has no `INSERT` or `DELETE` on data tables. Creating and deleting records always goes through `admin.php` or the API, so VICIdial's own logic runs.

Test from the MCP server:

```bash
mysql -h VICIDIAL_SERVER_IP -u aibot_ro -p asterisk -e "SELECT COUNT(*) FROM vicidial_campaigns;"
```

### Metric definitions

| Metric | Formula |
|---|---|
| Answered | Calls whose status has `human_answered = 'Y'` (campaign status first, then system status) |
| Drops | Statuses DROP, XDROP, PDROP |
| Drop % of answered | drops ÷ answered × 100 (VICIdial's `drops_answers_today_pct`) |
| Drop % of calls | drops ÷ all calls × 100 |
| Sales | Calls whose status has `sale = 'Y'` |
| Agent time | Sums of talk, pause, wait, dispo, dead seconds; values over 65,000 s count as 0, as VICIdial's own reports do |
| Inbound dropped | DROP, XDROP, TIMEOT, AFTHRS, NANQUE, IQNANQ, MAXCAL, QVMAIL |
| Service level | Answered within N seconds (default 20) ÷ all inbound calls × 100 |

"Today" comes from the database server's clock, so reports follow the dialer's time zone.

## 6. Configuration (`.env`)

| Variable | Example | Purpose |
|---|---|---|
| `MCP_PORT` | 3100 | MCP server port (localhost) |
| `MCP_TOKEN` | 64 hex characters | Shared secret between `web.js` and `server.js` |
| `VICI_API_URL` | `http://VICIDIAL_SERVER_IP/vicidial/non_agent_api.php` | Non-agent API endpoint |
| `VICI_API_USER` / `VICI_API_PASS` | | API user (4.1) |
| `VICI_SOURCE` | aibot | Value of `source=` in API logs |
| `VICI_ADMIN_URL` | `http://VICIDIAL_SERVER_IP/vicidial/admin.php` | Admin interface |
| `VICI_ADMIN_USER` / `VICI_ADMIN_PASS` | aibotadm / xxx | Admin web user (4.2) |
| `VICI_DB_HOST` / `VICI_DB_PORT` / `VICI_DB_NAME` | VICIDIAL_SERVER_IP / 3306 / asterisk | VICIdial database |
| `VICI_DB_RO_USER` / `VICI_DB_RO_PASS` | aibot_ro / xxx | Read-only database user |
| `VICI_DB_RW_USER` / `VICI_DB_RW_PASS` | aibot_rw / xxx | Restricted write user |
| `UI_HOST` / `UI_PORT` | 0.0.0.0 / 3200 | Web UI address; 127.0.0.1 for SSH-tunnel-only access |
| `UI_PASSWORD` | 10+ characters | Web UI login |
| `ANTHROPIC_API_KEY` | `sk-ant-api...` | Your own Claude API key |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Model name |
| `AGENT_ALLOWED_TOOLS` | `ALL` or a comma list | Limits the tools the agent sees (fewer tools, fewer tokens) |
| `LEAD_IMPORT_CONCURRENCY` | 4 | Parallel `add_lead` calls during CSV upload |

## 7. How it works

Every chat message runs the same loop: the model picks a tool, the MCP server runs it against VICIdial, the model reads the result and either picks another tool or answers. The model never touches VICIdial directly.

| Path | Tools | What the handler does | How success is decided |
|---|---|---|---|
| Non-agent API | `vici_<function>` (63) | GET with source, user, pass, function and arguments; 60 s timeout | VICIdial's first word: `SUCCESS:` / `ERROR:` / `NOTICE:` or data rows |
| admin.php | `vici_admin_add_*`, `copy_*`, `delete_*`, `logout_*` (15) | Checks the record does or does not exist; POSTs the form with HTTP Basic auth | Re-queries the database: the record must now exist or be gone |
| SQL | `vici_report_*`, `vici_db_query`, settings tools | Parameterised queries; updates on the write pool followed by a `vicidial_admin_log` row | Database result |

**Confirmation for risky actions.** Deletes, resets, logouts and setting changes run in two passes. The first call changes nothing and returns `CONFIRMATION REQUIRED` with a preview. Only after the user agrees does the model call again with `confirm=YES`. This is enforced in the tool code, not only in the model's instructions.

Long API output is cut at 15,000 characters so one export cannot flood the model.

## Tool reference

| Family | Tools | Channel | File |
|---|---|---|---|
| Metrics and reports | 12 | SQL, read-only user | `vicidial_reports.js` |
| Admin actions | 15 | admin.php | `vicidial_admin.js` |
| Settings and assignment | 3 | SQL, write user | `vicidial_admin.js` |
| VICIdial API | 63 | Non-agent API | `vicidial.js` |

Each tool's parameters and description are in its zod schema in the source files above.

## Files

| File | Process | Responsibility |
|---|---|---|
| `server.js` | dialer-mcp | Express on 127.0.0.1:3100; Bearer token check; stateless Streamable HTTP; registers all tools |
| `vicidial.js` | dialer-mcp | 63 non-agent API tools generated from one definition table |
| `vicidial_reports.js` | dialer-mcp | 11 report tools and `vici_db_query`, a guarded read-only query tool |
| `vicidial_admin.js` | dialer-mcp | 15 admin.php actions; settings viewer and editor; user-group campaign assignment |
| `vicidial_db.js` | dialer-mcp | Connection pools; table formatter; admin-log writer; secret-column filter |
| `web.js` | dialer-ui | Login, sessions, the AI agent, chat, lead import, static files |
| `public/index.html` | browser | Chat page, result cards, lead upload screen |
| `ecosystem.config.cjs` | PM2 | Starts both processes |
| `vicibox_grants.sql` | VICIdial server | Creates the two database users (section 5) |

## Security notes

- Keep port 3100 on localhost. Expose 3200 only to your own network, or bind it to 127.0.0.1 and use an SSH tunnel.
- Use the VICIdial IP list (4.3) and the database host restriction (5) so leaked credentials are useless from elsewhere.
- Give the bot users only the permissions you want the bot to have. Leave the delete permissions at 0 if you don't want it deleting anything.
- Never commit `.env`.

## Contributing

VICIdial is large and one person can't test all of it. Bug reports, test results on other VICIdial versions, and pull requests are welcome through GitHub issues and pull requests.

## Licence

Copyright (C) 2026 the contributors.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, version 3. It is distributed WITHOUT ANY WARRANTY. See [LICENSE](LICENSE).

VICIdial is a trademark of its respective owners. This project is independent and is not affiliated with or endorsed by the VICIdial Group.
