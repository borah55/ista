'use strict';

/**
 * Initializes the MySQL schema and creates a default admin user.
 *
 * Usage:
 *   node backend/database/init.js [adminEmail] [adminPassword]
 *
 * Re-running is safe: schema uses CREATE TABLE IF NOT EXISTS and
 * INSERT IGNORE for defaults.
 */

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const config = require('../config/config');
const logger = require('../utils/logger');

async function run() {
  const adminEmail = process.argv[2] || 'admin@example.com';
  const adminPassword = process.argv[3] || 'ChangeMe123!';

  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
  });

  logger.info(`Creating database "${config.db.database}" if not exists...`);
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${config.db.database}\`
     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conn.query(`USE \`${config.db.database}\``);

  logger.info('Loading schema...');
  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  // mysql2 with multipleStatements:true accepts the whole file
  await conn.query(schemaSql);
  logger.info('Schema applied.');

  // Seed admin
  const hash = bcrypt.hashSync(adminPassword, config.security.bcryptRounds);
  await conn.execute(
    `INSERT INTO users (email, username, password_hash, role, status)
     VALUES (?, ?, ?, 'admin', 'active')
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role='admin', status='active'`,
    [adminEmail, 'admin', hash]
  );
  logger.info(`Admin ready: ${adminEmail} / ${adminPassword}`);

  await conn.end();
  logger.info('Database initialization complete.');
}

run().catch((err) => {
  logger.error('Init failed:', err.message);
  process.exit(1);
});
