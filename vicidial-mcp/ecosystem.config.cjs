// PM2 process file. The .cjs extension is required because the project uses ES modules.
// Change cwd if you install somewhere other than /opt/ai-agents/dialer-mcp.
module.exports = {
  apps: [
    { name: 'dialer-mcp', script: 'server.js', cwd: '/opt/ai-agents/dialer-mcp', max_memory_restart: '300M' },
    { name: 'dialer-ui',  script: 'web.js',    cwd: '/opt/ai-agents/dialer-mcp', max_memory_restart: '300M' },
  ],
};
