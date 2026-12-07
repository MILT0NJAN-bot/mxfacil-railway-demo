require('dotenv').config();
const pool = require('../src/config/db');
const { BillingService } = require('../src/services/facturacion/service');
const service = new BillingService();
let stopping=false;
process.on('SIGINT',()=>{stopping=true;});
process.on('SIGTERM',()=>{stopping=true;});
async function run() {
  if (process.env.BILLING_WORKER_ENABLED!=='true') throw new Error('BILLING_WORKER_DISABLED');
  do {
    await service.work();
    if (!process.argv.includes('--once') && !stopping) await new Promise(resolve=>setTimeout(resolve,10000));
  } while (!process.argv.includes('--once') && !stopping);
}
run().catch(()=>{console.error('Facturación: worker detenido; revisa configuración y base de datos.');process.exitCode=1;}).finally(()=>pool.end());
