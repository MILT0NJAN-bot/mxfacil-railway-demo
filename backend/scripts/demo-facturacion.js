const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const mysql=require('mysql2/promise');
const dotenv=require('dotenv');
const backend=path.resolve(__dirname,'..'),workspace=path.resolve(backend,'..');
const scenario=require('../test/facturacion-demo-case.json');
const runtimePath=path.join(workspace,'.audit/facturacion/demo/runtime.json');
const children=[];
let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children)if(child.exitCode===null)child.kill();process.exitCode=code;}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
async function waitReady(url,timeout=45000){const end=Date.now()+timeout;while(Date.now()<end){try{const r=await fetch(url,{signal:AbortSignal.timeout(1500)});if(r.ok)return r;}catch{/* Arranque en curso. */}await new Promise(resolve=>setTimeout(resolve,600));}throw new Error('El servicio local no termino de iniciar: '+url);}
async function main(){
  try{const r=await fetch(`http://127.0.0.1:${scenario.apiPort}/demo-ready`,{signal:AbortSignal.timeout(1000)});if(r.ok&&(await r.json()).case===scenario.id){console.log(`La demo ya esta abierta: http://127.0.0.1:${scenario.apiPort}/demo`);return;}}catch{/* Sin demo previa. */}
  const runtime=fs.existsSync(runtimePath)?JSON.parse(fs.readFileSync(runtimePath)):{};
  let python=process.env.MXFACIL_DEMO_PYTHON||runtime.python;
  if(!python||!fs.existsSync(python)){
    try{python=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$demoRuntimePackage = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if ($demoRuntimePackage) { Join-Path $demoRuntimePackage.InstallLocation 'dependencies\\python\\python.exe' }"],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000}).trim();}
    catch{throw new Error('No se encontro el Python de Codex. Configura MXFACIL_DEMO_PYTHON con un Python que tenga reportlab.');}
  }
  if(!python||!fs.existsSync(python))throw new Error('No se encontro el runtime PDF. Abre Codex o configura MXFACIL_DEMO_PYTHON.');
  execFileSync(python,['-c','import reportlab'],{stdio:['ignore','pipe','pipe'],timeout:15000});
  fs.mkdirSync(path.dirname(runtimePath),{recursive:true});fs.writeFileSync(runtimePath,JSON.stringify({python},null,2)+'\n');
  const configured=fs.existsSync(path.join(backend,'.env'))?dotenv.parse(fs.readFileSync(path.join(backend,'.env'))):{};
  const password=process.env.AUDIT_MYSQL_ROOT_PASSWORD||configured.MYSQL_ROOT_PASSWORD||'';
  async function checkDb(){let conn;try{conn=await mysql.createConnection({host:'127.0.0.1',port:3318,user:'root',password,connectTimeout:2000});await conn.query('SELECT 1');}finally{if(conn)await conn.end();}}
  try{await checkDb();}catch(error){
    if(!['ECONNREFUSED','ETIMEDOUT','ECONNRESET'].includes(error.code))throw new Error('MySQL local requiere revisar sus credenciales; no se han cambiado contrasenas.');
    try{execFileSync('docker',['start','mxfacil_db'],{stdio:['ignore','pipe','pipe'],timeout:15000});}catch{throw new Error('Abre Docker Desktop y vuelve a iniciar esta demostracion.');}
    let connected=false;for(let i=0;i<20;i++){try{await checkDb();connected=true;break;}catch{await new Promise(resolve=>setTimeout(resolve,700));}}
    if(!connected)throw new Error('MySQL de pruebas no responde en 127.0.0.1:3318.');
  }
  const guidePath=path.join(workspace,'output/pdf/caso-prueba-facturacion-2026-11-19.pdf');
  if(!fs.existsSync(guidePath))execFileSync(python,[path.join(backend,'test/facturacion-demo-pdf.py'),'--guide',path.join(backend,'test/facturacion-demo-case.json'),'--output',guidePath],{stdio:['ignore','pipe','pipe'],timeout:20000});
  const api=spawn(process.execPath,[path.join(backend,'test/serve-demo-facturacion.js')],{cwd:backend,stdio:'inherit',env:{...process.env,AUDIT_MYSQL_ROOT_PASSWORD:password,MXFACIL_DEMO_PYTHON:python}});children.push(api);
  api.once('exit',code=>{if(!stopping)stop(code||1);});
  const ready=await(await waitReady(`http://127.0.0.1:${scenario.apiPort}/demo-ready`)).json();
  if(!ready.demo||ready.case!==scenario.id)throw new Error('El puerto de la API no corresponde a esta demostracion.');
  const front=spawn(process.execPath,[path.join(workspace,'frontend/node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(scenario.uiPort),'--strictPort'],{cwd:path.join(workspace,'frontend'),stdio:'inherit',env:{...process.env,VITE_API_URL:`http://127.0.0.1:${scenario.apiPort}`,VITE_FACTURACION_DEMO:'true',VITE_STRIPE_PUBLIC_KEY:'',VITE_PAYPAL_CLIENT_ID:''}});children.push(front);
  front.once('exit',code=>{if(!stopping)stop(code||1);});
  await(await waitReady(`http://127.0.0.1:${scenario.uiPort}`)).arrayBuffer();
  if(process.argv.includes('--comprobar-arranque')){console.log(JSON.stringify({startup:'passed',database:ready.database,case:scenario.id}));stop();return;}
  console.log('\nDEMO LOCAL LISTA - datos ficticios y proveedor fiscal simulado.');
  console.log(`Abre http://127.0.0.1:${scenario.apiPort}/demo para ver cuentas, pedidos y pasos.`);
  console.log('Deja esta consola abierta. Ctrl+C cierra solo los dos servicios de la demostracion.\n');
}
main().catch(error=>{console.error('Demostracion:',error.message);stop(1);});
