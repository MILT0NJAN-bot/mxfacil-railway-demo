const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({
  testDir:'./e2e',fullyParallel:false,workers:1,timeout:45000,retries:0,
  outputDir:'../.audit/facturacion-e2e',reporter:'list',
  use:{baseURL:'http://127.0.0.1:5178',channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
  webServer:[
    {command:'node ../backend/test/serve-facturacion.js',url:'http://127.0.0.1:3008/fiscal-e2e-ready',timeout:60000,reuseExistingServer:false},
    {command:'npm run dev -- --host 127.0.0.1 --port 5178 --strictPort',url:'http://127.0.0.1:5178',timeout:60000,reuseExistingServer:false,
      env:{VITE_API_URL:'http://127.0.0.1:3008'}}
  ]
});
