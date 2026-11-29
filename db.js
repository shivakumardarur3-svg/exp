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

  -- Friend Udhar / Lent & Borrowed Tracker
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

  -- Application settings & budgets
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

/**
 * Settings helpers
 */
function getSetting(key, defaultValue = null) {
  try {
    const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key);
    return row ? row.value : defaultValue;
  } catch (err) {
    return defaultValue;
  }
}

function setSetting(key, value) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value));
  return value;
}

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
 * -----------------------------------------------------------------------------
 * Friend Udhar / Lent & Borrowed Operations
 * -----------------------------------------------------------------------------
 */

function addFriendDue({ friend_name, type, amount, reason = '' }) {
  const normalizedName = friend_name.trim();
  const res = db.prepare(`
    INSERT INTO friend_dues (friend_name, type, amount, reason, status)
    VALUES (?, ?, ?, ?, 'PENDING')
  `).run(normalizedName, type, amount, reason);

  const id = Number(res.lastInsertRowid);
  return db.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(id);
}

function getFriendDues({ status, friend_name } = {}) {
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
  const rows = db.prepare(query).all(...params);
  return rows.map(r => ({ ...r }));
}

function settleFriendDue(id) {
  db.prepare(`
    UPDATE friend_dues
    SET status = 'SETTLED', settled_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(id);
  return db.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(id);
}

function settleFriendDuesByName(friend_name, amountToSettle = null) {
  const dues = getFriendDues({ status: 'PENDING', friend_name });
  if (dues.length === 0) return { settledCount: 0, totalSettled: 0 };

  let remaining = amountToSettle ? Number(amountToSettle) : Infinity;
  let totalSettled = 0;
  let settledCount = 0;

  for (const d of dues) {
    if (remaining <= 0) break;
    if (d.amount <= remaining) {
      settleFriendDue(d.id);
      totalSettled += d.amount;
      remaining -= d.amount;
      settledCount++;
    } else {
      // Partial settlement: reduce existing due and record settled piece
      const partial = remaining;
      db.prepare(`UPDATE friend_dues SET amount = amount - ? WHERE id = ?`).run(partial, d.id);
      totalSettled += partial;
      remaining = 0;
      break;
    }
  }

  return { settledCount, totalSettled };
}

function deleteFriendDue(id) {
  const existing = db.prepare(`SELECT * FROM friend_dues WHERE id = ?`).get(id);
  if (!existing) return null;
  db.prepare(`DELETE FROM friend_dues WHERE id = ?`).run(id);
  return existing;
}

function getFriendDuesSummary() {
  const pending = db.prepare(`
    SELECT 
      friend_name,
      SUM(CASE WHEN type = 'LENT' THEN amount ELSE 0 END) AS lent,
      SUM(CASE WHEN type = 'BORROWED' THEN amount ELSE 0 END) AS borrowed
    FROM friend_dues
    WHERE status = 'PENDING'
    GROUP BY LOWER(friend_name)
  `).all();

  let totalLentPending = 0;
  let totalBorrowedPending = 0;

  const friends = pending.map(r => {
    const lent = Number(r.lent || 0);
    const borrowed = Number(r.borrowed || 0);
    const net = lent - borrowed; // Positive = friend owes me; Negative = I owe friend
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

function getTradingStats() {
  // Capital invested (Transactions categorized under 'Trading & Investments')
  const investedRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'EXPENSE' AND category LIKE '%Trading%'
  `).get();
  const totalInvested = Number(investedRow.total);

  // Trading profits / gains (Income categorized under Trading)
  const profitsRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' AND category LIKE '%Trading%'
  `).get();
  const totalProfits = Number(profitsRow.total);

  // This month's trading additions
  const monthInvestedRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'EXPENSE' AND category LIKE '%Trading%'
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const investedThisMonth = Number(monthInvestedRow.total);

  const monthProfitsRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' AND category LIKE '%Trading%'
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const profitsThisMonth = Number(monthProfitsRow.total);

  // Recent trading transactions
  const recentTrading = db.prepare(`
    SELECT * FROM transactions 
    WHERE category LIKE '%Trading%' 
    ORDER BY created_at DESC LIMIT 10
  `).all().map(r => ({ ...r }));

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
 * Comprehensive Analytics Statistics
 * -----------------------------------------------------------------------------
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

  // Grandfather support totals (All-time and This Month)
  const grandFatherAllTimeRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' AND category LIKE '%Grandfather%'
  `).get();
  const totalGrandfatherSupport = Number(grandFatherAllTimeRow.total);

  const grandFatherThisMonthRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total 
    FROM transactions 
    WHERE type = 'INCOME' 
      AND category LIKE '%Grandfather%' 
      AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
  `).get();
  const grandFatherThisMonth = Number(grandFatherThisMonthRow.total);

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

  // Budget calculations
  const savedBudget = getSetting('monthly_budget', config.DEFAULT_MONTHLY_BUDGET);
  const monthlyBudget = Number(savedBudget) || config.DEFAULT_MONTHLY_BUDGET;
  const budgetRemaining = Math.max(0, monthlyBudget - spentThisMonth);
  const budgetUsedPercent = monthlyBudget > 0 ? Math.min(100, Math.round((spentThisMonth / monthlyBudget) * 100)) : 0;

  // Days left in current month calculation for safe daily spend
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-based
  const totalDaysInMonth = new Date(year, month + 1, 0).getDate();
  const currentDay = now.getDate();
  const daysRemaining = Math.max(1, totalDaysInMonth - currentDay + 1);
  const safeDailySpend = Math.max(0, Math.round(budgetRemaining / daysRemaining));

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

  // Friend dues summary
  const friendDuesSummary = getFriendDuesSummary();

  // Trading summary
  const tradingStats = getTradingStats();

  return {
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
 * Dad / Family Accountability Report Generator
 * -----------------------------------------------------------------------------
 */

function getDadReport() {
  const stats = getStats();
  const monthName = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });

  // Categorize breakdown cleanly for parents
  const catMap = {};
  for (const item of stats.categoryExpensesMonth) {
    catMap[item.category] = item.total;
  }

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
  getSetting,
  setSetting,
  addTransaction,
  getTransactionById,
  deleteTransaction,
  undoLastTransaction,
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
