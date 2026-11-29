const RPC = require('discord-rpc')
const c = new RPC.Client({ transport: 'ipc' })
const id = '1576708299909501069'
c.on('ready', () => { console.log('READY — client id valid, discord sees it'); c.destroy(); process.exit(0) })
c.on('disconnected', () => { console.log('DISCONNECTED'); process.exit(1) })
c.login({ clientId: id }).then(() => {}).catch((e) => { console.log('LOGIN REJECTED:', e && e.message ? e.message : e); process.exit(2) })
setTimeout(() => { console.log('TIMEOUT — no ipc pipe, discord desktop probably not running'); process.exit(3) }, 10000)
