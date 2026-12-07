// Explicit setup for a new, empty demonstration database. Never resets existing data.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
(async () => {
  const database = process.env.DB_NAME;
  if (!database || !/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('DB_NAME inválido');
  const conn = await mysql.createConnection({host:process.env.DB_HOST,port:Number(process.env.DB_PORT || 3306),user:process.env.DB_USER,password:process.env.DB_PASS || process.env.DB_PASSWORD,database,multipleStatements:true});
  try {
    const [tables] = await conn.query('SHOW TABLES');
    if (tables.length) throw new Error('La base ya contiene tablas; no se modificó.');
    const schema = fs.readFileSync(path.join(__dirname,'../db/init.sql'),'utf8')
      .replace(/CREATE DATABASE IF NOT EXISTS mxfacil\s+CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;/i,'')
      .replace(/USE mxfacil;/i,'');
    await conn.query(schema);
    console.log('Base de demostración inicializada.');
  } finally { await conn.end(); }
})().catch(error => { console.error('No se inicializó:', error.code || error.message); process.exitCode=1; });
