// db.js - SQLite database operations using Node.js built-in node:sqlite
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const config = require('./config');

const dbPath = path.resolve(__dirname, config.DB_FILE);
const db = new DatabaseSync(dbPath);

// Initialize schema
db.exec(`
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
`);

/**
 * Add a new transaction (Income or Expense)
 */
function addTransaction({ type, amount, category, description, source = 'WhatsApp', raw_message = '', payment_method = 'UPI / Cash', created_at = null }) {
  let stmt;
  let res;
  if (created_at) {
    stmt = db.prepare(`
      INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    res = stmt.run(type, amount, category, description || '', payment_method, source, raw_message, created_at);
  } else {
    stmt = db.prepare(`
      INSERT INTO transactions (type, amount, category, description, payment_method, source, raw_message)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    res = stmt.run(type, amount, category, description || '', payment_method, source, raw_message);
  }

  const id = Number(res.lastInsertRowid);
  return getTransactionById(id);
}

/**
 * Get transaction by ID
 */
function getTransactionById(id) {
  const row = db.prepare(`SELECT * FROM transactions WHERE id = ?`).get(id);
  return row ? { ...row } : null;
}

/**
 * Delete a transaction by ID
 */
function deleteTransaction(id) {
  const existing = getTransactionById(id);
  if (!existing) return null;
  db.prepare(`DELETE FROM transactions WHERE id = ?`).run(id);
  return existing;
}

/**
 * Undo / Delete the most recently recorded transaction
 */
function undoLastTransaction() {
  const last = db.prepare(`SELECT * FROM transactions ORDER BY id DESC LIMIT 1`).get();
  if (!last) return null;
  db.prepare(`DELETE FROM transactions WHERE id = ?`).run(last.id);
  return { ...last };
}

/**
 * Get filtered transactions list
 */
function getTransactions({ limit = 100, offset = 0, type, category, search, startDate, endDate } = {}) {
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
    query += ` AND date(created_at) >= date(?)`;
    params.push(startDate);
  }
  if (endDate) {
    query += ` AND date(created_at) <= date(?)`;
    params.push(endDate);
  }
  if (search) {
    query += ` AND (description LIKE ? OR category LIKE ? OR raw_message LIKE ?)`;
    const s = `%${search}%`;
    params.push(s, s, s);
  }

  query += ` ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const rows = db.prepare(query).all(...params);
  return rows.map(r => ({ ...r }));
}

/**
 * Get comprehensive analytics statistics
 */
function getStats() {
  // All-time Totals
  const incomeRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'INCOME'`).get();
  const expenseRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'EXPENSE'`).get();

  const totalIncome = Number(incomeRow.total);
  const totalExpense = Number(expenseRow.total);
  const currentBalance = totalIncome - totalExpense;

  // Father support totals (All-time and This Month)
  const fatherAllTimeRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' AND category LIKE '%Father%'
  `).get();
  const totalFatherSupport = Number(fatherAllTimeRow.total);

  const fatherThisMonthRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' 
      AND category LIKE '%Father%' 
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const fatherThisMonth = Number(fatherThisMonthRow.total);

  // This Month Totals
  const monthExpenseRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'EXPENSE' 
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const spentThisMonth = Number(monthExpenseRow.total);

  const monthIncomeRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' 
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const incomeThisMonth = Number(monthIncomeRow.total);

  // Today's Spent
  const todayExpenseRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'EXPENSE' 
      AND date(created_at) = date('now', 'localtime')
  `).get();
  const spentToday = Number(todayExpenseRow.total);

  // Category breakdown for Current Month (Expenses)
  const categoryExpensesMonth = db.prepare(`
    SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count
    FROM transactions
    WHERE type = 'EXPENSE'
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
    GROUP BY category
    ORDER BY total DESC
  `).all().map(r => ({ ...r }));

  // Category breakdown All-Time (Expenses)
  const categoryExpensesAllTime = db.prepare(`
    SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*) as count
    FROM transactions
    WHERE type = 'EXPENSE'
    GROUP BY category
    ORDER BY total DESC
  `).all().map(r => ({ ...r }));

  // Daily spending trend (Last 14 days)
  const dailyTrend = db.prepare(`
    SELECT date(created_at) AS date, COALESCE(SUM(amount), 0) AS total
    FROM transactions
    WHERE type = 'EXPENSE' 
      AND date(created_at) >= date('now', 'localtime', '-14 days')
    GROUP BY date(created_at)
    ORDER BY date(created_at) ASC
  `).all().map(r => ({ ...r }));

  // Monthly summary (Last 6 months)
  const monthlyComparison = db.prepare(`
    SELECT 
      strftime('%Y-%m', created_at) AS month,
      SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END) AS income,
      SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END) AS expense
    FROM transactions
    WHERE created_at >= datetime('now', 'localtime', '-6 months')
    GROUP BY strftime('%Y-%m', created_at)
    ORDER BY month ASC
  `).all().map(r => ({ ...r }));

  return {
    currentBalance,
    totalIncome,
    totalExpense,
    totalFatherSupport,
    fatherThisMonth,
    spentThisMonth,
    incomeThisMonth,
    spentToday,
    categoryExpensesMonth,
    categoryExpensesAllTime,
    dailyTrend,
    monthlyComparison
  };
}

/**
 * Export all transactions as CSV
 */
function exportCSV() {
  const rows = db.prepare(`SELECT * FROM transactions ORDER BY created_at DESC`).all();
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
  db,
  addTransaction,
  getTransactionById,
  deleteTransaction,
  undoLastTransaction,
  getTransactions,
  getStats,
  exportCSV
};
