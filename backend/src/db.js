const { Pool } = require('pg');
const sealed = require('./lib/sealedColumns');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL error:', err);
});

// The saved connections in `settings` are locked in the database and open in code (lib/sealedColumns.js)
pool.query = sealed.wrap(pool.query.bind(pool));

module.exports = pool;
