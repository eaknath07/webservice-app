import { database, migrate } from './db.js';
const source = await database().initialize();
try { await migrate(source); console.log('WorkSphere schema is current'); }
finally { await source.destroy(); }
