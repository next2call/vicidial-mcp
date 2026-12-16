-- Run on the ViciBox server (VICIDIAL SERVER IP) as MySQL root: mysql < vicibox_grants.sql
-- Change both passwords before running.
CREATE USER IF NOT EXISTS 'aibot_ro'@'MCP SERVER IP' IDENTIFIED BY 'CHANGE_RO_PASSWORD';
GRANT SELECT ON asterisk.* TO 'aibot_ro'@'MCP SERVER IP';

CREATE USER IF NOT EXISTS 'aibot_rw'@'MCP SERVER IP' IDENTIFIED BY 'CHANGE_RW_PASSWORD';
GRANT SELECT, UPDATE ON asterisk.vicidial_campaigns TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_lists TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_users TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_user_groups TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_inbound_groups TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_inbound_dids TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_call_times TO 'aibot_rw'@'MCP SERVER IP';
GRANT SELECT, UPDATE ON asterisk.vicidial_scripts TO 'aibot_rw'@'MCP SERVER IP';
GRANT INSERT ON asterisk.vicidial_admin_log TO 'aibot_rw'@'MCP SERVER IP';
FLUSH PRIVILEGES;
