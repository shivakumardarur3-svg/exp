// db.js - Dual Database Adapter: MySQL (MySQL Workbench) with SQLite Local Fallback
const mysql = require('mysql2/promise');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const config = require('./config');

let activeEngine = 'sqlite'; // 'mysql' | 'sqlite'
let mysqlPool = null;
let sqliteDb = null;

// Initialize SQLite
function initSQLite() {
  const dbPath = path.resolve(__dirname, config.DB_FILE);
  sqliteDb = new DatabaseSync(dbPath);

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE')),
      amount REAL NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      payment_method TEXT DEFAULT 'UPI / Cash',
      source TEXT DEFAULT 'WhatsApp',
      raw_message TEXT,
      created_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
    CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
    CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category);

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

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);
}

// Initialize MySQL
async function initMySQL() {
  const { host, port, user, password, database } = config.MYSQL;

  // 1. First connect without database to ensure database exists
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

  // 3. Create tables in MySQL
  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      type ENUM('INCOME', 'EXPENSE') NOT NULL,
      amount DECIMAL(12, 2) NOT NULL,
      category VARCHAR(150) NOT NULL,
      description VARCHAR(500) DEFAULT '',
      payment_method VARCHAR(100) DEFAULT 'UPI / Cash',
      source VARCHAR(50) DEFAULT 'WhatsApp',
      raw_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_type (type),
      INDEX idx_created_at (created_at),
      INDEX idx_category (category)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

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

  await mysqlPool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      \`key\` VARCHAR(100) PRIMARY KEY,
      \`value\` TEXT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  console.log(`\n============================================================`);
  console.log(`🐬 [MySQL Connected] Storing data in MySQL (${database})!`);
  console.log(`🖥️ You can inspect and run queries in MySQL Workbench on localhost:${port}`);
  console.log(`============================================================\n`);
  activeEngine = 'mysql';
}

// Bootstrap Database
let initPromise = (async () => {
  initSQLite(); // SQLite is always ready as base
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
 * -----------------------------------------------------------------------------
 * Settings
 * -----------------------------------------------------------------------------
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
 * -----------------------------------------------------------------------------
 * Transactions CRUD
 * -----------------------------------------------------------------------------
 */

async function addTransaction({ type, amount, category, description, source = 'WhatsApp', raw_message = '', payment_method = 'UPI / Cash', created_at = null }) {
  await ensureReady();
  let insertId;

  if (activeEngine === 'mysql') {
    if (created_at) {
      const [res] = await mysqlPool.query(
        `INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [type, amount, category, description || '', payment_method, source, raw_message, created_at]
      );
      insertId = res.insertId;
    } else {
      const [res] = await mysqlPool.query(
        `INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [type, amount, category, description || '', payment_method, source, raw_message]
      );
      insertId = res.insertId;
    }
  } else {
    let res;
    if (created_at) {
      const stmt = sqliteDb.prepare(`INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      res = stmt.run(type, amount, category, description || '', payment_method, source, raw_message, created_at);
    } else {
      const stmt = sqliteDb.prepare(`INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      res = stmt.run(type, amount, category, description || '', payment_method, source, raw_message);
    }
    insertId = Number(res.lastInsertRowid);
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

// Remove all transactions & reset database
async function clearAllTransactions() {
  await ensureReady();
  if (activeEngine === 'mysql') {
    await mysqlPool.query(`DELETE FROM transactions`);
    await mysqlPool.query(`DELETE FROM friend_dues`);
    await mysqlPool.query(`ALTER TABLE transactions AUTO_INCREMENT = 1`);
    await mysqlPool.query(`ALTER TABLE friend_dues AUTO_INCREMENT = 1`);
  } else {
    sqliteDb.exec(`
      DELETE FROM transactions;
      DELETE FROM friend_dues;
      DELETE FROM sqlite_sequence WHERE name IN ('transactions', 'friend_dues');
    `);
  }
  return { success: true, message: 'All transactions and dues deleted.' };
}

async function getTransactions({ limit = 100, offset = 0, type, category, search, startDate, endDate } = {}) {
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
  if (startDate) {
    query += activeEngine === 'mysql' ? ` AND DATE(created_at) >= DATE(?)` : ` AND date(created_at) >= date(?)`;
    params.push(startDate);
  }
  if (endDate) {
    query += activeEngine === 'mysql' ? ` AND DATE(created_at) <= DATE(?)` : ` AND date(created_at) <= date(?)`;
    params.push(endDate);
  }
  if (search) {
    query += ` AND (description LIKE ? OR category LIKE ? OR raw_message LIKE ?)`;
    const s = `%${search}%`;
    params.push(s, s, s);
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
 * -----------------------------------------------------------------------------
 * Friend Udhar / Dues Operations
 * -----------------------------------------------------------------------------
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
 * -----------------------------------------------------------------------------
 * Trading & Investment Calculations
 * -----------------------------------------------------------------------------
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
 * -----------------------------------------------------------------------------
 * Analytics Statistics
 * -----------------------------------------------------------------------------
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

    const [fAll] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Father%'`);
    totalFatherSupport = Number(fAll[0].total);

    const [fMon] = await mysqlPool.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Father%' AND DATE_FORMAT(created_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')`);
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

    const fAllRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Father%'`).get();
    totalFatherSupport = Number(fAllRow.total);

    const fMonRow = sqliteDb.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME' AND category LIKE '%Father%' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')`).get();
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

  // Budget calculations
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
    tradingStats
  };
}

/**
 * -----------------------------------------------------------------------------
 * Dad / Family Report
 * -----------------------------------------------------------------------------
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
    tradingInvested: stats.tradingStats.investedThisMonth
  };
}

/**
 * -----------------------------------------------------------------------------
 * Export CSV
 * -----------------------------------------------------------------------------
 */

async function exportCSV() {
  const rows = await getTransactions({ limit: 10000 });
  const headers = ['ID', 'Date & Time', 'Type', 'Amount', 'Category', 'Description', 'Payment Method', 'Source', 'Raw WhatsApp Message'];
  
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
      r.type,
      r.amount,
      escapeCSV(r.category),
      escapeCSV(r.description),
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
  getStats,
  getDadReport,
  exportCSV
};
