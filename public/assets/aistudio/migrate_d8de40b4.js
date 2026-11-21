// Applies schema.sql to the database in DATABASE_URL. Safe to run repeatedly.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/db');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Database schema is up to date.');
  await pool.end();
})().catch(async (err) => {
  console.error('Migration failed:', err.message);
  await pool.end();
  process.exit(1);
});
