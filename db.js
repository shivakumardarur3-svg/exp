// db.js - Dual Database Adapter: MySQL (MySQL Workbench) with SQLite Local Fallback
// Joint Family Agriculture, Shared Income & Separate Student Expansions
const mysql = require('mysql2/promise');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const config = require('./config');

let activeEngine = 'sqlite'; // 'mysql' | 'sqlite'
let mysqlPool = null;
let sqliteDb = null;

// Safe helper to add column to SQLite if not exists
function ensureSQLiteColumn(db, table, columnDef, columnName) {
  try {
    const info = db.prepare(`PRAGMA table_info(${table})`).all();
    const hasCol = info.some(c => c.name.toLowerCase() === columnName.toLowerCase());
    if (!hasCol) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
    }
  } catch (err) {
    // ignore if already exists
  }
}

// Default Joint Family Members
const DEFAULT_JOINT_MEMBERS = config.FAMILY_MEMBERS || [
  { id: 'shiva', name: 'Shiva', role: 'Student (Engineering)', defaultPhone: '919108944718' },
  { id: 'father', name: 'Father / Dad', role: 'Father / Head of Family', defaultPhone: '' },
  { id: 'uncle', name: 'Dad\'s Brother / Uncle', role: 'Uncle / Co-Head (Farm & Family)', defaultPhone: '' },
  { id: 'brother', name: 'Brother', role: 'Student (Education)', defaultPhone: '' },
  { id: 'sister', name: 'Sister', role: 'Student (Education)', defaultPhone: '' },
  { id: 'mother', name: 'Mother', role: 'Mother (Home & Groceries)', defaultPhone: '' }
];

// Initialize SQLite
function initSQLite() {
  const dbPath = path.resolve(__dirname, config.DB_FILE);
  sqliteDb = new DatabaseSync(dbPath);

  // 1. Transactions
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE')),
      amount REAL NOT NULL,
      category TEXT NOT NULL,
      sub_category TEXT DEFAULT '',
      description TEXT,
      remarks TEXT DEFAULT '',
      member_name TEXT DEFAULT 'Shiva',
      member_phone TEXT DEFAULT '',
      given_by TEXT DEFAULT '',
      given_to TEXT DEFAULT '',
      is_family_work INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'UPI / Cash',
      source TEXT DEFAULT 'WhatsApp',
      raw_message TEXT,
      created_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
    CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
    CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category);
  `);

  ensureSQLiteColumn(sqliteDb, 'transactions', 'sub_category TEXT DEFAULT \'\'', 'sub_category');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'remarks TEXT DEFAULT \'\'', 'remarks');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'member_name TEXT DEFAULT \'Shiva\'', 'member_name');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'member_phone TEXT DEFAULT \'\'', 'member_phone');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'given_by TEXT DEFAULT \'\'', 'given_by');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'given_to TEXT DEFAULT \'\'', 'given_to');
  ensureSQLiteColumn(sqliteDb, 'transactions', 'is_family_work INTEGER DEFAULT 0', 'is_family_work');

  // 2. Family Members
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS family_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      role TEXT DEFAULT 'Member',
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_family_phone ON family_members(phone);
  `);

  // Seed default Joint Family members
  const insertMember = sqliteDb.prepare(`
    INSERT INTO family_members (member_id, name, phone, role, notes)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(member_id) DO UPDATE SET 
      name = excluded.name, 
      role = excluded.role, 
      phone = CASE WHEN excluded.phone != '' THEN excluded.phone ELSE family_members.phone END
  `);

  for (const m of DEFAULT_JOINT_MEMBERS) {
    insertMember.run(m.id, m.name, m.defaultPhone || '', m.role, m.role);
  }

  // 3. Family Internal Transfers (Dad/Uncle gives money to children/members)
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS family_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_member TEXT NOT NULL,
      to_member TEXT NOT NULL,
      amount REAL NOT NULL,
      purpose TEXT DEFAULT '',
      spent_on_family REAL DEFAULT 0,
      spent_on_personal REAL DEFAULT 0,
      remaining_balance REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'SETTLED')),
      created_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_transfers_from ON family_transfers(from_member);
    CREATE INDEX IF NOT EXISTS idx_transfers_to ON family_transfers(to_member);
    CREATE INDEX IF NOT EXISTS idx_transfers_status ON family_transfers(status);
  `);

  // 4. Friend Dues
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS friend_dues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('LENT', 'BORROWED')),
      amount REAL NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'SETTLED')),
      settled_at DATETIME,
      created_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_dues_friend ON friend_dues(friend_name);
    CREATE INDEX IF NOT EXISTS idx_dues_status ON friend_dues(status);
  `);

  // 5. Settings
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);
}

// Safe helper to add column to MySQL if not exists
async function ensureMySQLColumn(pool, table, columnDef, columnName) {
  try {
    const [cols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, columnName]
    );
    if (cols.length === 0) {
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN ${columnDef}`);
    }
  } catch (err) {
    // ignore
  }
}

// Initialize MySQL
async function initMySQL() {
  const { host, port, user, password, database } = config.MYSQL;

  // 1. Connect without database to ensure DB exists
  const tempConn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    connectTimeout: 2000
  });

  await tempConn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  await tempConn.end();

  // 2. Create connection pool
  mysqlPool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  });

  // 3. Transactions Table
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      type ENUM('INCOME', 'EXPENSE') NOT NULL,
      amount DECIMAL(12, 2) NOT NULL,
      category VARCHAR(150) NOT NULL,
      sub_category VARCHAR(150) DEFAULT '',
      description VARCHAR(500) DEFAULT '',
      remarks VARCHAR(500) DEFAULT '',
      member_name VARCHAR(100) DEFAULT 'Shiva',
      member_phone VARCHAR(50) DEFAULT '',
      given_by VARCHAR(100) DEFAULT '',
      given_to VARCHAR(100) DEFAULT '',
      is_family_work TINYINT(1) DEFAULT 0,
      payment_method VARCHAR(100) DEFAULT 'UPI / Cash',
      source VARCHAR(50) DEFAULT 'WhatsApp',
      raw_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_type (type),
      INDEX idx_created_at (created_at),
      INDEX idx_category (category),
      INDEX idx_sub_category (sub_category),
      INDEX idx_member (member_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await ensureMySQLColumn(mysqlPool, 'transactions', 'sub_category VARCHAR(150) DEFAULT \'\'', 'sub_category');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'remarks VARCHAR(500) DEFAULT \'\'', 'remarks');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'member_name VARCHAR(100) DEFAULT \'Shiva\'', 'member_name');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'member_phone VARCHAR(50) DEFAULT \'\'', 'member_phone');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'given_by VARCHAR(100) DEFAULT \'\'', 'given_by');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'given_to VARCHAR(100) DEFAULT \'\'', 'given_to');
  await ensureMySQLColumn(mysqlPool, 'transactions', 'is_family_work TINYINT(1) DEFAULT 0', 'is_family_work');

  // 4. Family Members Table
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS family_members (
      id INT AUTO_INCREMENT PRIMARY KEY,
      member_id VARCHAR(50) NOT NULL UNIQUE,
      name VARCHAR(100) NOT NULL,
      phone VARCHAR(50) DEFAULT '',
      role VARCHAR(100) DEFAULT 'Member',
      notes VARCHAR(255) DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_phone (phone)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Seed default Joint Family members in MySQL
  for (const m of DEFAULT_JOINT_MEMBERS) {
    await mysqlPool.query(`
      INSERT INTO family_members (member_id, name, phone, role, notes)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE 
        name = VALUES(name), 
        role = VALUES(role), 
        phone = CASE WHEN VALUES(phone) != '' THEN VALUES(phone) ELSE phone END
    `, [m.id, m.name, m.defaultPhone || '', m.role, m.role]);
  }

  // 5. Family Internal Transfers Table
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS family_transfers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      from_member VARCHAR(100) NOT NULL,
      to_member VARCHAR(100) NOT NULL,
      amount DECIMAL(12, 2) NOT NULL,
      purpose VARCHAR(255) DEFAULT '',
      spent_on_family DECIMAL(12, 2) DEFAULT 0,
      spent_on_personal DECIMAL(12, 2) DEFAULT 0,
      remaining_balance DECIMAL(12, 2) DEFAULT 0,
      status ENUM('ACTIVE', 'SETTLED') DEFAULT 'ACTIVE',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_from (from_member),
      INDEX idx_to (to_member),
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // 6. Friend Dues Table
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS friend_dues (
      id INT AUTO_INCREMENT PRIMARY KEY,
      friend_name VARCHAR(100) NOT NULL,
      type ENUM('LENT', 'BORROWED') NOT NULL,
      amount DECIMAL(12, 2) NOT NULL,
      reason VARCHAR(255) DEFAULT '',
      status ENUM('PENDING', 'SETTLED') DEFAULT 'PENDING',
      settled_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_friend (friend_name),
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // 7. Settings Table
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      \`key\` VARCHAR(100) PRIMARY KEY,
      \`value\` TEXT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  console.log(`\n============================================================`);
  console.log(`🐬 [MySQL Connected] Storing Joint Family data in MySQL (${database})!`);
  console.log(`🖥️ You can inspect and run queries in MySQL Workbench on localhost:${port}`);
  console.log(`============================================================\n`);
  activeEngine = 'mysql';
}

// Bootstrap Database
let initPromise = (async () => {
  initSQLite();
  if (config.DB_TYPE === 'mysql') {
    try {
      await initMySQL();
    } catch (err) {
      console.warn(`\n⚠️ [MySQL Notice]: Could not connect to MySQL at ${config.MYSQL.host}:${config.MYSQL.port}`);
      console.warn(`   Reason: ${err.message}`);
      console.warn(`   💡 Tip: Set your MySQL password in .env or config.js (DB_PASSWORD=your_password).`);
      console.warn(`   🔄 Operating smoothly with local SQLite database (expenses.db) in the meantime.\n`);
      activeEngine = 'sqlite';
    }
  } else {
    activeEngine = 'sqlite';
  }
})();

async function ensureReady() {
  await initPromise;
}

/**
 * Settings CRUD
 */
async function getSetting(key, defaultValue = null) {
  await ensureReady();
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT \`value\` FROM settings WHERE \`key\` = ?`, [key]);
    return rows.length > 0 ? rows[0].value : defaultValue;
  } else {
    const row = sqliteDb.prepare(`SELECT value FROM settings WHERE key = ?`).get(key);
    return row ? row.value : defaultValue;
  }
}

async function setSetting(key, value) {
  await ensureReady();
  const valStr = String(value);
  if (activeEngine === 'mysql') {
    await mysqlPool.query(
      `INSERT INTO settings (\`key\`, \`value\`) VALUES (?, ?) ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`)`,
      [key, valStr]
    );
  } else {
    sqliteDb.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, valStr);
  }
  return value;
}

/**
 * Family Members Registry
 */
async function getFamilyMembers() {
  await ensureReady();
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM family_members ORDER BY id ASC`);
    return rows;
  } else {
    return sqliteDb.prepare(`SELECT * FROM family_members ORDER BY id ASC`).all().map(r => ({ ...r }));
  }
}

async function upsertFamilyMember({ member_id, name, phone = '', role = 'Member', notes = '' }) {
  await ensureReady();
  const cleanId = (member_id || name.toLowerCase().replace(/[^a-z0-9]/g, '')).trim();
  const cleanPhone = phone ? phone.replace(/[^0-9]/g, '') : '';

  if (activeEngine === 'mysql') {
    await mysqlPool.query(`
      INSERT INTO family_members (member_id, name, phone, role, notes)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE name = VALUES(name), phone = VALUES(phone), role = VALUES(role), notes = VALUES(notes)
    `, [cleanId, name.trim(), cleanPhone, role, notes]);
    const [rows] = await mysqlPool.query(`SELECT * FROM family_members WHERE member_id = ?`, [cleanId]);
    return rows[0];
  } else {
    sqliteDb.prepare(`
      INSERT INTO family_members (member_id, name, phone, role, notes)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(member_id) DO UPDATE SET name = excluded.name, phone = excluded.phone, role = excluded.role, notes = excluded.notes
    `).run(cleanId, name.trim(), cleanPhone, role, notes);
    return sqliteDb.prepare(`SELECT * FROM family_members WHERE member_id = ?`).get(cleanId);
  }
}

async function getMemberByPhone(phone) {
  await ensureReady();
  if (!phone) return null;
  const digits = phone.replace(/[^0-9]/g, '');
  const last10 = digits.slice(-10);

  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM family_members WHERE phone LIKE ? LIMIT 1`, [`%${last10}`]);
    return rows.length > 0 ? rows[0] : null;
  } else {
    const row = sqliteDb.prepare(`SELECT * FROM family_members WHERE phone LIKE ? LIMIT 1`).get(`%${last10}`);
    return row ? { ...row } : null;
  }
}

async function getMemberByName(name) {
  await ensureReady();
  if (!name) return null;
  const clean = name.trim().toLowerCase();

  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM family_members WHERE LOWER(name) LIKE ? OR LOWER(member_id) = ? LIMIT 1`, [`%${clean}%`, clean]);
    return rows.length > 0 ? rows[0] : null;
  } else {
    const row = sqliteDb.prepare(`SELECT * FROM family_members WHERE LOWER(name) LIKE ? OR LOWER(member_id) = ? LIMIT 1`).get(`%${clean}%`, clean);
    return row ? { ...row } : null;
  }
}

/**
 * Family Internal Money Handovers (Dad or Uncle giving money to Children/Members)
 */
async function addFamilyTransfer({ from_member = 'Father', to_member = 'Shiva', amount, purpose = '' }) {
  await ensureReady();
  const amt = parseFloat(amount);

  if (activeEngine === 'mysql') {
    const [res] = await mysqlPool.query(`
      INSERT INTO family_transfers (from_member, to_member, amount, purpose, spent_on_family, spent_on_personal, remaining_balance, status)
      VALUES (?, ?, ?, ?, 0, 0, ?, 'ACTIVE')
    `, [from_member, to_member, amt, purpose, amt]);

    const [rows] = await mysqlPool.query(`SELECT * FROM family_transfers WHERE id = ?`, [res.insertId]);
    return rows[0];
  } else {
    const res = sqliteDb.prepare(`
      INSERT INTO family_transfers (from_member, to_member, amount, purpose, spent_on_family, spent_on_personal, remaining_balance, status)
      VALUES (?, ?, ?, ?, 0, 0, ?, 'ACTIVE')
    `).run(from_member, to_member, amt, purpose, amt);

    return sqliteDb.prepare(`SELECT * FROM family_transfers WHERE id = ?`).get(Number(res.lastInsertRowid));
  }
}

async function getFamilyTransfers({ status, to_member, from_member } = {}) {
  await ensureReady();
  let query = `SELECT * FROM family_transfers WHERE 1=1`;
  const params = [];

  if (status) {
    query += ` AND status = ?`;
    params.push(status);
  }
  if (to_member) {
    query += ` AND LOWER(to_member) LIKE ?`;
    params.push(`%${to_member.toLowerCase()}%`);
  }
  if (from_member) {
    query += ` AND LOWER(from_member) LIKE ?`;
    params.push(`%${from_member.toLowerCase()}%`);
  }

  query += ` ORDER BY created_at DESC, id DESC`;

  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(query, params);
    return rows;
  } else {
    return sqliteDb.prepare(query).all(...params).map(r => ({ ...r }));
  }
}

async function recordSpendingFromTransfer({ to_member = 'Shiva', amount, is_family_work = true }) {
  await ensureReady();
  const amt = parseFloat(amount);
  const activeTransfers = await getFamilyTransfers({ status: 'ACTIVE', to_member });
  if (activeTransfers.length === 0) return null;

  const target = activeTransfers[0];
  const spentFamily = is_family_work ? Number(target.spent_on_family) + amt : Number(target.spent_on_family);
  const spentPersonal = !is_family_work ? Number(target.spent_on_personal) + amt : Number(target.spent_on_personal);
  const remaining = Math.max(0, Number(target.amount) - (spentFamily + spentPersonal));
  const newStatus = remaining <= 0 ? 'SETTLED' : 'ACTIVE';

  if (activeEngine === 'mysql') {
    await mysqlPool.query(`
      UPDATE family_transfers 
      SET spent_on_family = ?, spent_on_personal = ?, remaining_balance = ?, status = ?
      WHERE id = ?
    `, [spentFamily, spentPersonal, remaining, newStatus, target.id]);
  } else {
    sqliteDb.prepare(`
      UPDATE family_transfers 
      SET spent_on_family = ?, spent_on_personal = ?, remaining_balance = ?, status = ?
      WHERE id = ?
    `).run(spentFamily, spentPersonal, remaining, newStatus, target.id);
  }

  return {
    transferId: target.id,
    from_member: target.from_member,
    to_member: target.to_member,
    spentFamily,
    spentPersonal,
    remaining,
    status: newStatus
  };
}

/**
 * Transactions CRUD
 */
async function addTransaction({ 
  type, 
  amount, 
  category, 
  sub_category = '', 
  description = '', 
  remarks = '', 
  member_name = 'Shiva', 
  member_phone = '', 
  given_by = '', 
  given_to = '', 
  is_family_work = 0, 
  source = 'WhatsApp', 
  raw_message = '', 
  payment_method = 'UPI / Cash', 
  created_at = null 
}) {
  await ensureReady();
  let insertId;

  const cleanSubCategory = sub_category || '';
  const cleanRemarks = remarks || description || '';
  const cleanMemberName = member_name || 'Shiva';
  const cleanMemberPhone = member_phone || '';
  const cleanGivenBy = given_by || '';
  const cleanGivenTo = given_to || '';
  const familyWorkFlag = is_family_work ? 1 : 0;

  if (activeEngine === 'mysql') {
    const sql = created_at
      ? `INSERT INTO transactions (type, amount, category, sub_category, description, remarks, member_name, member_phone, given_by, given_to, is_family_work, payment_method, source, raw_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO transactions (type, amount, category, sub_category, description, remarks, member_name, member_phone, given_by, given_to, is_family_work, payment_method, source, raw_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
      type, amount, category, cleanSubCategory, description || '', cleanRemarks,
      cleanMemberName, cleanMemberPhone, cleanGivenBy, cleanGivenTo, familyWorkFlag,
      payment_method, source, raw_message
    ];
    if (created_at) params.push(created_at);

    const [res] = await mysqlPool.query(sql, params);
    insertId = res.insertId;
  } else {
    const sql = created_at
      ? `INSERT INTO transactions (type, amount, category, sub_category, description, remarks, member_name, member_phone, given_by, given_to, is_family_work, payment_method, source, raw_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO transactions (type, amount, category, sub_category, description, remarks, member_name, member_phone, given_by, given_to, is_family_work, payment_method, source, raw_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
      type, amount, category, cleanSubCategory, description || '', cleanRemarks,
      cleanMemberName, cleanMemberPhone, cleanGivenBy, cleanGivenTo, familyWorkFlag,
      payment_method, source, raw_message
    ];
    if (created_at) params.push(created_at);

    const stmt = sqliteDb.prepare(sql);
    const res = stmt.run(...params);
    insertId = Number(res.lastInsertRowid);
  }

  // If this was spending from handed over family money, update family_transfers
  if (type === 'EXPENSE' && (familyWorkFlag === 1 || cleanGivenBy.toLowerCase().includes('father') || cleanGivenBy.toLowerCase().includes('uncle'))) {
    await recordSpendingFromTransfer({ to_member: cleanMemberName, amount, is_family_work: true });
  }

  return await getTransactionById(insertId);
}

async function getTransactionById(id) {
  await ensureReady();
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM transactions WHERE id = ?`, [id]);
    return rows.length > 0 ? rows[0] : null;
  } else {
    const row = sqliteDb.prepare(`SELECT * FROM transactions WHERE id = ?`).get(id);
    return row ? { ...row } : null;
  }
}

async function deleteTransaction(id) {
  await ensureReady();
  const existing = await getTransactionById(id);
  if (!existing) return null;

  if (activeEngine === 'mysql') {
    await mysqlPool.query(`DELETE FROM transactions WHERE id = ?`, [id]);
  } else {
    sqliteDb.prepare(`DELETE FROM transactions WHERE id = ?`).run(id);
  }
  return existing;
}

async function undoLastTransaction() {
  await ensureReady();
  let last;
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM transactions ORDER BY id DESC LIMIT 1`);
    last = rows.length > 0 ? rows[0] : null;
    if (last) {
      await mysqlPool.query(`DELETE FROM transactions WHERE id = ?`, [last.id]);
    }
  } else {
    last = sqliteDb.prepare(`SELECT * FROM transactions ORDER BY id DESC LIMIT 1`).get();
    if (last) {
      sqliteDb.prepare(`DELETE FROM transactions WHERE id = ?`).run(last.id);
    }
  }
  return last ? { ...last } : null;
}

async function clearAllTransactions() {
  await ensureReady();
  if (activeEngine === 'mysql') {
    await mysqlPool.query(`DELETE FROM transactions`);
    await mysqlPool.query(`DELETE FROM friend_dues`);
    await mysqlPool.query(`DELETE FROM family_transfers`);
    await mysqlPool.query(`ALTER TABLE transactions AUTO_INCREMENT = 1`);
    await mysqlPool.query(`ALTER TABLE friend_dues AUTO_INCREMENT = 1`);
    await mysqlPool.query(`ALTER TABLE family_transfers AUTO_INCREMENT = 1`);
  } else {
    sqliteDb.exec(`
      DELETE FROM transactions;
      DELETE FROM friend_dues;
      DELETE FROM family_transfers;
      DELETE FROM sqlite_sequence WHERE name IN ('transactions', 'friend_dues', 'family_transfers');
    `);
  }
  return { success: true, message: 'All transactions, dues, and family handovers cleared.' };
}

async function getTransactions({ limit = 100, offset = 0, type, category, sub_category, member_name, search, startDate, endDate } = {}) {
  await ensureReady();
  let query = `SELECT * FROM transactions WHERE 1=1`;
  const params = [];

  if (type) {
    query += ` AND type = ?`;
    params.push(type);
  }
  if (category) {
    query += ` AND category = ?`;
    params.push(category);
  }
  if (sub_category) {
    query += ` AND sub_category = ?`;
    params.push(sub_category);
  }
  if (member_name) {
    query += ` AND LOWER(member_name) LIKE ?`;
    params.push(`%${member_name.toLowerCase().trim()}%`);
  }
  if (startDate) {
    query += activeEngine === 'mysql' ? ` AND DATE(created_at) >= DATE(?)` : ` AND date(created_at) >= date(?)`;
    params.push(startDate);
  }
  if (endDate) {
    query += activeEngine === 'mysql' ? ` AND DATE(created_at) <= DATE(?)` : ` AND date(created_at) <= date(?)`;
    params.push(endDate);
  }
  if (search) {
    query += ` AND (description LIKE ? OR category LIKE ? OR sub_category LIKE ? OR remarks LIKE ? OR raw_message LIKE ? OR member_name LIKE ?)`;
    const s = `%${search}%`;
    params.push(s, s, s, s, s, s);
  }

  query += ` ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`;
  params.push(Number(limit), Number(offset));

  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(query, params);
    return rows;
  } else {
    const rows = sqliteDb.prepare(query).all(...params);
    return rows.map(r => ({ ...r }));
  }
}

/**
 * Friend Udhar / Dues
 */
async function addFriendDue({ friend_name, type, amount, reason = '' }) {
  await ensureReady();
  const normalizedName = friend_name.trim();

  if (activeEngine === 'mysql') {
    const [res] = await mysqlPool.query(
      `INSERT INTO friend_dues (friend_name, type, amount, reason, status) VALUES (?, ?, ?, ?, 'PENDING')`,
      [normalizedName, type, amount, reason]
    );
    const [rows] = await mysqlPool.query(`SELECT * FROM friend_dues WHERE id = ?`, [res.insertId]);
    return rows[0];
  } else {
    const res = sqliteDb.prepare(`
      INSERT INTO friend_dues (friend_name, type, amount, reason, status) VALUES (?, ?, ?, ?, 'PENDING')
    `).run(normalizedName, type, amount, reason);
    return sqliteDb.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(Number(res.lastInsertRowid));
  }
}

async function getFriendDues({ status, friend_name } = {}) {
  await ensureReady();
  let query = `SELECT * FROM friend_dues WHERE 1=1`;
  const params = [];

  if (status) {
    query += ` AND status = ?`;
    params.push(status);
  }
  if (friend_name) {
    query += ` AND LOWER(friend_name) = LOWER(?)`;
    params.push(friend_name.trim());
  }

  query += ` ORDER BY status ASC, created_at DESC`;

  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(query, params);
    return rows;
  } else {
    const rows = sqliteDb.prepare(query).all(...params);
    return rows.map(r => ({ ...r }));
  }
}

async function settleFriendDue(id) {
  await ensureReady();
  if (activeEngine === 'mysql') {
    await mysqlPool.query(
      `UPDATE friend_dues SET status = 'SETTLED', settled_at = NOW() WHERE id = ?`,
      [id]
    );
    const [rows] = await mysqlPool.query(`SELECT * FROM friend_dues WHERE id = ?`, [id]);
    return rows[0];
  } else {
    sqliteDb.prepare(`
      UPDATE friend_dues SET status = 'SETTLED', settled_at = datetime('now', 'localtime') WHERE id = ?
    `).run(id);
    return sqliteDb.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(id);
  }
}

async function settleFriendDuesByName(friend_name, amountToSettle = null) {
  const dues = await getFriendDues({ status: 'PENDING', friend_name });
  if (dues.length === 0) return { settledCount: 0, totalSettled: 0 };

  let remaining = amountToSettle ? Number(amountToSettle) : Infinity;
  let totalSettled = 0;
  let settledCount = 0;

  for (const d of dues) {
    if (remaining <= 0) break;
    const dueAmount = Number(d.amount);
    if (dueAmount <= remaining) {
      await settleFriendDue(d.id);
      totalSettled += dueAmount;
      remaining -= dueAmount;
      settledCount++;
    } else {
      const partial = remaining;
      if (activeEngine === 'mysql') {
        await mysqlPool.query(`UPDATE friend_dues SET amount = amount - ? WHERE id = ?`, [partial, d.id]);
      } else {
        sqliteDb.prepare(`UPDATE friend_dues SET amount = amount - ? WHERE id = ?`).run(partial, d.id);
      }
      totalSettled += partial;
      remaining = 0;
      break;
    }
  }

  return { settledCount, totalSettled };
}

async function deleteFriendDue(id) {
  await ensureReady();
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`SELECT * FROM friend_dues WHERE id = ?`, [id]);
    if (rows.length === 0) return null;
    await mysqlPool.query(`DELETE FROM friend_dues WHERE id = ?`, [id]);
    return rows[0];
  } else {
    const existing = sqliteDb.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(id);
    if (!existing) return null;
    sqliteDb.prepare(`DELETE FROM friend_dues WHERE id = ?`).run(id);
    return existing;
  }
}

async function getFriendDuesSummary() {
  await ensureReady();
  let pending;
  if (activeEngine === 'mysql') {
    const [rows] = await mysqlPool.query(`
      SELECT 
        friend_name,
        SUM(CASE WHEN type = 'LENT' THEN amount ELSE 0 END) AS lent,
        SUM(CASE WHEN type = 'BORROWED' THEN amount ELSE 0 END) AS borrowed
      FROM friend_dues
      WHERE status = 'PENDING'
      GROUP BY LOWER(friend_name), friend_name
    `);
    pending = rows;
  } else {
    pending = sqliteDb.prepare(`
      SELECT 
        friend_name,
        SUM(CASE WHEN type = 'LENT' THEN amount ELSE 0 END) AS lent,
        SUM(CASE WHEN type = 'BORROWED' THEN amount ELSE 0 END) AS borrowed
      FROM friend_dues
      WHERE status = 'PENDING'
      GROUP BY LOWER(friend_name)
    `).all();
  }

  let totalLentPending = 0;
  let totalBorrowedPending = 0;

  const friends = pending.map(r => {
    const lent = Number(r.lent || 0);
    const borrowed = Number(r.borrowed || 0);
    const net = lent - borrowed;
    totalLentPending += lent;
    totalBorrowedPending += borrowed;
    return {
      friend_name: r.friend_name,
      lent,
      borrowed,
      net
    };
  });

  return {
    totalLentPending,
    totalBorrowedPending,
    netFriendBalance: totalLentPending - totalBorrowedPending,
    friends
  };
}

/**
 * Trading & Investments
 */
async function getTradingStats() {
  await ensureReady();
  let totalInvested = 0;
  let totalProfits = 0;
  let investedThisMonth = 0;
  let profitsThisMonth = 0;
  let recentTrading = [];

  if (activeEngine === 'mysql') {
    const [invRows] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category LIKE '%Trading%'`);
    totalInvested = Number(invRows[0].total);

    const [profRows] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Trading%'`);
    totalProfits = Number(profRows[0].total);

    const [mInv] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category LIKE '%Trading%' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    investedThisMonth = Number(mInv[0].total);

    const [mProf] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Trading%' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    profitsThisMonth = Number(mProf[0].total);

    const [recent] = await mysqlPool.query(`SELECT * FROM transactions WHERE category LIKE '%Trading%' ORDER BY created_at DESC LIMIT 10`);
    recentTrading = recent;
  } else {
    const invRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category LIKE '%Trading%'`).get();
    totalInvested = Number(invRow.total);

    const profRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Trading%'`).get();
    totalProfits = Number(profRow.total);

    const mInvRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category LIKE '%Trading%' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    investedThisMonth = Number(mInvRow.total);

    const mProfRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Trading%' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    profitsThisMonth = Number(mProfRow.total);

    recentTrading = sqliteDb.prepare(`SELECT * FROM transactions WHERE category LIKE '%Trading%' ORDER BY created_at DESC LIMIT 10`).all().map(r => ({ ...r }));
  }

  return {
    totalInvested,
    totalProfits,
    netTradingCapital: totalInvested + totalProfits,
    investedThisMonth,
    profitsThisMonth,
    recentTrading
  };
}

/**
 * Joint Family Summary & Separate Student Accounts
 */
async function getFamilySummary() {
  await ensureReady();

  let agriExpenseTotal = 0;
  let agriExpenseSubcategories = [];
  let agriIncomeTotal = 0;
  let agriIncomeSubcategories = [];
  let healthExpenseTotal = 0;
  let healthExpenseSubcategories = [];
  let bankDepositTotal = 0;
  let familyNeedsTotal = 0;
  let memberBreakdown = [];
  let activeTransfers = [];

  if (activeEngine === 'mysql') {
    // Agriculture Expenses
    const [aeTotal] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Agriculture & Farming'`);
    agriExpenseTotal = Number(aeTotal[0].total);

    const [aeSubs] = await mysqlPool.query(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' AND category = 'Agriculture & Farming'
      GROUP BY sub_category ORDER BY total DESC
    `);
    agriExpenseSubcategories = aeSubs;

    // Agriculture Income
    const [aiTotal] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category = 'Agriculture Income / Crop Sale' OR category LIKE '%Govt Subsidy%')`);
    agriIncomeTotal = Number(aiTotal[0].total);

    const [aiSubs] = await mysqlPool.query(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'INCOME' AND (category = 'Agriculture Income / Crop Sale' OR category LIKE '%Govt Subsidy%')
      GROUP BY sub_category ORDER BY total DESC
    `);
    agriIncomeSubcategories = aiSubs;

    // Health Expenses
    const [heTotal] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Health & Medical'`);
    healthExpenseTotal = Number(heTotal[0].total);

    const [heSubs] = await mysqlPool.query(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' AND category = 'Health & Medical'
      GROUP BY sub_category ORDER BY total DESC
    `);
    healthExpenseSubcategories = heSubs;

    // Bank Deposits
    const [bdTotal] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE category = 'Bank Deposit / Savings'`);
    bankDepositTotal = Number(bdTotal[0].total);

    // Family Needs & Kirana
    const [fnTotal] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Family Needs & Kirana'`);
    familyNeedsTotal = Number(fnTotal[0].total);

    // Member-wise Breakdown
    const [mBreak] = await mysqlPool.query(`
      SELECT 
        member_name,
        SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END) AS total_income,
        SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END) AS total_expense,
        COUNT(*) as transaction_count
      FROM transactions
      GROUP BY member_name
      ORDER BY total_expense DESC
    `);
    memberBreakdown = mBreak;

    const [trans] = await mysqlPool.query(`SELECT * FROM family_transfers ORDER BY status ASC, created_at DESC`);
    activeTransfers = trans;

  } else {
    // SQLite
    const aeRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Agriculture & Farming'`).get();
    agriExpenseTotal = Number(aeRow.total);

    agriExpenseSubcategories = sqliteDb.prepare(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' AND category = 'Agriculture & Farming'
      GROUP BY sub_category ORDER BY total DESC
    `).all().map(r => ({ ...r }));

    const aiRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category = 'Agriculture Income / Crop Sale' OR category LIKE '%Govt Subsidy%')`).get();
    agriIncomeTotal = Number(aiRow.total);

    agriIncomeSubcategories = sqliteDb.prepare(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'INCOME' AND (category = 'Agriculture Income / Crop Sale' OR category LIKE '%Govt Subsidy%')
      GROUP BY sub_category ORDER BY total DESC
    `).all().map(r => ({ ...r }));

    const heRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Health & Medical'`).get();
    healthExpenseTotal = Number(heRow.total);

    healthExpenseSubcategories = sqliteDb.prepare(`
      SELECT sub_category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' AND category = 'Health & Medical'
      GROUP BY sub_category ORDER BY total DESC
    `).all().map(r => ({ ...r }));

    const bdRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE category = 'Bank Deposit / Savings'`).get();
    bankDepositTotal = Number(bdRow.total);

    const fnRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND category = 'Family Needs & Kirana'`).get();
    familyNeedsTotal = Number(fnRow.total);

    memberBreakdown = sqliteDb.prepare(`
      SELECT 
        member_name,
        SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END) AS total_income,
        SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END) AS total_expense,
        COUNT(*) as transaction_count
      FROM transactions
      GROUP BY member_name
      ORDER BY total_expense DESC
    `).all().map(r => ({ ...r }));

    activeTransfers = sqliteDb.prepare(`SELECT * FROM family_transfers ORDER BY status ASC, created_at DESC`).all().map(r => ({ ...r }));
  }

  // Calculate internal handovers
  let totalGivenByHeads = 0;
  let totalSpentOnFamilyWorks = 0;
  let totalSpentOnPersonal = 0;
  let totalHandoverRemaining = 0;

  activeTransfers.forEach(t => {
    totalGivenByHeads += Number(t.amount || 0);
    totalSpentOnFamilyWorks += Number(t.spent_on_family || 0);
    totalSpentOnPersonal += Number(t.spent_on_personal || 0);
    totalHandoverRemaining += Number(t.remaining_balance || 0);
  });

  // Calculate Separate Student Expansions (Shiva, Brother, Sister)
  const studentNames = ['Shiva', 'Brother', 'Sister'];
  const studentsSummary = [];

  for (const sName of studentNames) {
    let studentExpenses = 0;
    let educationSpent = 0;
    let livingSpent = 0;
    let personalSpent = 0;
    let familyWorkSpent = 0;
    let totalReceived = 0;
    let studentCashInHand = 0;

    activeTransfers.filter(t => t.to_member.toLowerCase().includes(sName.toLowerCase())).forEach(t => {
      totalReceived += Number(t.amount || 0);
      studentCashInHand += Number(t.remaining_balance || 0);
    });

    const txs = await getTransactions({ member_name: sName, limit: 500 });
    txs.forEach(tx => {
      if (tx.type === 'EXPENSE') {
        studentExpenses += Number(tx.amount);
        if (/education|fees|books|study|xerox|exam/i.test(tx.category) || /education|fees|books|study|xerox|exam/i.test(tx.sub_category)) {
          educationSpent += Number(tx.amount);
        } else if (/food|mess|room|hostel|pg|rent|travel/i.test(tx.category) || /food|mess|room|hostel|pg|rent|travel/i.test(tx.sub_category)) {
          livingSpent += Number(tx.amount);
        } else if (tx.is_family_work === 1) {
          familyWorkSpent += Number(tx.amount);
        } else {
          personalSpent += Number(tx.amount);
        }
      } else if (tx.type === 'INCOME') {
        totalReceived += Number(tx.amount);
      }
    });

    studentsSummary.push({
      name: sName,
      totalReceived,
      totalSpent: studentExpenses,
      educationSpent,
      livingSpent,
      personalSpent,
      familyWorkSpent,
      cashInHand: studentCashInHand,
      balance: totalReceived - studentExpenses
    });
  }

  return {
    agriExpenseTotal,
    agriExpenseSubcategories,
    agriIncomeTotal,
    agriIncomeSubcategories,
    healthExpenseTotal,
    healthExpenseSubcategories,
    bankDepositTotal,
    familyNeedsTotal,
    memberBreakdown,
    activeTransfers,
    studentsSummary,
    transfersSummary: {
      totalGivenByHeads,
      totalSpentOnFamilyWorks,
      totalSpentOnPersonal,
      totalHandoverRemaining
    }
  };
}

/**
 * Analytics Statistics
 */
async function getStats() {
  await ensureReady();

  let totalIncome = 0;
  let totalExpense = 0;
  let totalFatherSupport = 0;
  let fatherThisMonth = 0;
  let totalGrandfatherSupport = 0;
  let grandFatherThisMonth = 0;
  let spentThisMonth = 0;
  let incomeThisMonth = 0;
  let spentToday = 0;
  let categoryExpensesMonth = [];
  let categoryExpensesAllTime = [];
  let dailyTrend = [];
  let monthlyComparison = [];

  if (activeEngine === 'mysql') {
    const [inc] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME'`);
    const [exp] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE'`);
    totalIncome = Number(inc[0].total);
    totalExpense = Number(exp[0].total);

    const [fAll] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category LIKE '%Father%' OR given_by LIKE '%Father%' OR given_by LIKE '%Uncle%')`);
    totalFatherSupport = Number(fAll[0].total);

    const [fMon] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category LIKE '%Father%' OR given_by LIKE '%Father%' OR given_by LIKE '%Uncle%') AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    fatherThisMonth = Number(fMon[0].total);

    const [gfAll] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Grandfather%'`);
    totalGrandfatherSupport = Number(gfAll[0].total);

    const [gfMon] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Grandfather%' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    grandFatherThisMonth = Number(gfMon[0].total);

    const [mExp] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    spentThisMonth = Number(mExp[0].total);

    const [mInc] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
    incomeThisMonth = Number(mInc[0].total);

    const [tExp] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND DATE(created_at) = CURDATE()`);
    spentToday = Number(tExp[0].total);

    const [catMon] = await mysqlPool.query(`
      SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m') 
      GROUP BY category ORDER BY total DESC
    `);
    categoryExpensesMonth = catMon;

    const [catAll] = await mysqlPool.query(`
      SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count 
      FROM transactions WHERE type = 'EXPENSE' 
      GROUP BY category ORDER BY total DESC
    `);
    categoryExpensesAllTime = catAll;

    const [trend] = await mysqlPool.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COALESCE(SUM(amount), 0) AS total 
      FROM transactions WHERE type = 'EXPENSE' AND created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY) 
      GROUP BY DATE(created_at), DATE_FORMAT(created_at, '%Y-%m-%d') ORDER BY date ASC
    `);
    dailyTrend = trend;

    const [comp] = await mysqlPool.query(`
      SELECT 
        DATE_FORMAT(created_at, '%Y-%m') AS month,
        SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END) AS income,
        SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END) AS expense
      FROM transactions
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
      GROUP BY DATE_FORMAT(created_at, '%Y-%m')
      ORDER BY month ASC
    `);
    monthlyComparison = comp;

  } else {
    // SQLite
    const incRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME'`).get();
    const expRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE'`).get();
    totalIncome = Number(incRow.total);
    totalExpense = Number(expRow.total);

    const fAllRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category LIKE '%Father%' OR given_by LIKE '%Father%' OR given_by LIKE '%Uncle%')`).get();
    totalFatherSupport = Number(fAllRow.total);

    const fMonRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND (category LIKE '%Father%' OR given_by LIKE '%Father%' OR given_by LIKE '%Uncle%') AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    fatherThisMonth = Number(fMonRow.total);

    const gfAllRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Grandfather%'`).get();
    totalGrandfatherSupport = Number(gfAllRow.total);

    const gfMonRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Grandfather%' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    grandFatherThisMonth = Number(gfMonRow.total);

    const mExpRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    spentThisMonth = Number(mExpRow.total);

    const mIncRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
    incomeThisMonth = Number(mIncRow.total);

    const tExpRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND date(created_at) = date('now', 'localtime')`).get();
    spentToday = Number(tExpRow.total);

    categoryExpensesMonth = sqliteDb.prepare(`SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count FROM transactions WHERE type = 'EXPENSE' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime') GROUP BY category ORDER BY total DESC`).all().map(r => ({ ...r }));
    categoryExpensesAllTime = sqliteDb.prepare(`SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count FROM transactions WHERE type = 'EXPENSE' GROUP BY category ORDER BY total DESC`).all().map(r => ({ ...r }));
    dailyTrend = sqliteDb.prepare(`SELECT date(created_at) AS date, COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE' AND date(created_at) >= date('now', 'localtime', '-14 days') GROUP BY date(created_at) ORDER BY date(created_at) ASC`).all().map(r => ({ ...r }));
    monthlyComparison = sqliteDb.prepare(`SELECT strftime('%Y-%m', created_at) AS month, SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END) AS income, SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END) AS expense FROM transactions WHERE created_at >= datetime('now', 'localtime', '-6 months') GROUP BY strftime('%Y-%m', created_at) ORDER BY month ASC`).all().map(r => ({ ...r }));
  }

  const currentBalance = totalIncome - totalExpense;

  const savedBudget = await getSetting('monthly_budget', config.DEFAULT_MONTHLY_BUDGET);
  const monthlyBudget = Number(savedBudget) || config.DEFAULT_MONTHLY_BUDGET;
  const budgetRemaining = Math.max(0, monthlyBudget - spentThisMonth);
  const budgetUsedPercent = monthlyBudget > 0 ? Math.min(100, Math.round((spentThisMonth / monthlyBudget) * 100)) : 0;

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const totalDaysInMonth = new Date(year, month + 1, 0).getDate();
  const currentDay = now.getDate();
  const daysRemaining = Math.max(1, totalDaysInMonth - currentDay + 1);
  const safeDailySpend = Math.max(0, Math.round(budgetRemaining / daysRemaining));

  const friendDuesSummary = await getFriendDuesSummary();
  const tradingStats = await getTradingStats();
  const familySummary = await getFamilySummary();

  return {
    databaseEngine: activeEngine,
    currentBalance,
    totalIncome,
    totalExpense,
    totalFatherSupport,
    fatherThisMonth,
    totalGrandfatherSupport,
    grandFatherThisMonth,
    spentThisMonth,
    incomeThisMonth,
    spentToday,
    monthlyBudget,
    budgetRemaining,
    budgetUsedPercent,
    safeDailySpend,
    daysRemaining,
    totalDaysInMonth,
    currentDay,
    categoryExpensesMonth,
    categoryExpensesAllTime,
    dailyTrend,
    monthlyComparison,
    friendDuesSummary,
    tradingStats,
    familySummary
  };
}

/**
 * Dad / Family Report
 */
async function getDadReport() {
  const stats = await getStats();
  const monthName = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });

  return {
    monthName,
    fatherThisMonth: stats.fatherThisMonth,
    totalFatherSupport: stats.totalFatherSupport,
    grandFatherThisMonth: stats.grandFatherThisMonth,
    totalGrandfatherSupport: stats.totalGrandfatherSupport,
    totalFamilySupportThisMonth: stats.fatherThisMonth + stats.grandFatherThisMonth,
    spentThisMonth: stats.spentThisMonth,
    currentBalance: stats.currentBalance,
    categories: stats.categoryExpensesMonth,
    tradingInvested: stats.tradingStats.investedThisMonth,
    familySummary: stats.familySummary
  };
}

/**
 * Export CSV
 */
async function exportCSV() {
  const rows = await getTransactions({ limit: 10000 });
  const headers = ['ID', 'Date & Time', 'Member', 'Phone', 'Type', 'Amount', 'Category', 'Sub-Category', 'Remarks / Description', 'Given By', 'Given To', 'Payment Method', 'Source', 'Raw WhatsApp Message'];
  
  const escapeCSV = (val) => {
    if (val === null || val === undefined) return '';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push([
      r.id,
      escapeCSV(r.created_at),
      escapeCSV(r.member_name),
      escapeCSV(r.member_phone),
      r.type,
      r.amount,
      escapeCSV(r.category),
      escapeCSV(r.sub_category),
      escapeCSV(r.remarks || r.description),
      escapeCSV(r.given_by),
      escapeCSV(r.given_to),
      escapeCSV(r.payment_method),
      escapeCSV(r.source),
      escapeCSV(r.raw_message)
    ].join(','));
  }
  return lines.join('\n');
}

module.exports = {
  getEngine: () => activeEngine,
  ensureReady,
  getSetting,
  setSetting,
  getFamilyMembers,
  upsertFamilyMember,
  getMemberByPhone,
  getMemberByName,
  addFamilyTransfer,
  getFamilyTransfers,
  recordSpendingFromTransfer,
  addTransaction,
  getTransactionById,
  deleteTransaction,
  undoLastTransaction,
  clearAllTransactions,
  getTransactions,
  addFriendDue,
  getFriendDues,
  settleFriendDue,
  settleFriendDuesByName,
  deleteFriendDue,
  getFriendDuesSummary,
  getTradingStats,
  getFamilySummary,
  getStats,
  getDadReport,
  exportCSV
};
