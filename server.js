// server.js - Express API and Dashboard Server
const express = require('express');
const path = require('node:path');
const config = require('./config');
const db = require('./db');
const parser = require('./parser');
const whatsapp = require('./whatsapp');

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// API: Get analytics statistics
app.get('/api/stats', (req, res) => {
  try {
    const stats = db.getStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Get transactions list
app.get('/api/transactions', (req, res) => {
  try {
    const { limit, offset, type, category, search, startDate, endDate } = req.query;
    const transactions = db.getTransactions({
      limit: limit ? parseInt(limit, 10) : 100,
      offset: offset ? parseInt(offset, 10) : 0,
      type,
      category,
      search,
      startDate,
      endDate
    });
    res.json({ success: true, data: transactions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Add transaction manually
app.post('/api/transactions', (req, res) => {
  try {
    const { type, amount, category, description, payment_method, date } = req.body;
    if (!type || !amount || !category) {
      return res.status(400).json({ success: false, error: 'Type, amount, and category are required' });
    }

    const created = db.addTransaction({
      type,
      amount: parseFloat(amount),
      category,
      description: description || '',
      payment_method: payment_method || 'UPI / Cash',
      source: 'Web Dashboard',
      created_at: date || null
    });

    res.json({ success: true, data: created, stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Delete transaction
app.delete('/api/transactions/:id', (req, res) => {
  try {
    const deleted = db.deleteTransaction(parseInt(req.params.id, 10));
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Transaction not found' });
    }
    res.json({ success: true, data: deleted, stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Undo last transaction
app.post('/api/undo', (req, res) => {
  try {
    const undone = db.undoLastTransaction();
    if (!undone) {
      return res.status(404).json({ success: false, error: 'No transaction to undo' });
    }
    res.json({ success: true, data: undone, stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Export CSV
app.get('/api/export/csv', (req, res) => {
  try {
    const csv = db.exportCSV();
    const filename = `student_expenses_${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Categories list
app.get('/api/categories', (req, res) => {
  res.json({ success: true, data: config.CATEGORIES });
});

// API: Settings
app.get('/api/settings', (req, res) => {
  try {
    const budget = db.getSetting('monthly_budget', config.DEFAULT_MONTHLY_BUDGET);
    res.json({
      success: true,
      data: {
        monthly_budget: Number(budget)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/settings', (req, res) => {
  try {
    const { monthly_budget } = req.body;
    if (monthly_budget !== undefined) {
      db.setSetting('monthly_budget', monthly_budget);
    }
    res.json({ success: true, stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Friend Udhar / Dues
app.get('/api/dues', (req, res) => {
  try {
    const { status, friend_name } = req.query;
    const dues = db.getFriendDues({ status, friend_name });
    const summary = db.getFriendDuesSummary();
    res.json({ success: true, data: dues, summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/dues', (req, res) => {
  try {
    const { friend_name, type, amount, reason } = req.body;
    if (!friend_name || !type || !amount) {
      return res.status(400).json({ success: false, error: 'Friend name, type (LENT/BORROWED), and amount are required' });
    }

    const created = db.addFriendDue({
      friend_name,
      type,
      amount: parseFloat(amount),
      reason: reason || ''
    });

    // Record corresponding wallet transaction
    db.addTransaction({
      type: type === 'LENT' ? 'EXPENSE' : 'INCOME',
      amount: parseFloat(amount),
      category: 'Friend / Refund',
      description: `${type === 'LENT' ? 'Lent to' : 'Borrowed from'} ${friend_name}: ${reason || 'General'}`,
      source: 'Web Dashboard'
    });

    res.json({ success: true, data: created, summary: db.getFriendDuesSummary(), stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/dues/:id/settle', (req, res) => {
  try {
    const settled = db.settleFriendDue(parseInt(req.params.id, 10));
    if (!settled) {
      return res.status(404).json({ success: false, error: 'Due not found' });
    }

    // Record wallet recovery transaction
    db.addTransaction({
      type: settled.type === 'LENT' ? 'INCOME' : 'EXPENSE',
      amount: settled.amount,
      category: 'Friend / Refund',
      description: `Settled with friend ${settled.friend_name}`,
      source: 'Web Dashboard'
    });

    res.json({ success: true, data: settled, summary: db.getFriendDuesSummary(), stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/dues/:id', (req, res) => {
  try {
    const deleted = db.deleteFriendDue(parseInt(req.params.id, 10));
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Due record not found' });
    }
    res.json({ success: true, data: deleted, summary: db.getFriendDuesSummary() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Trading & Investments
app.get('/api/trading', (req, res) => {
  try {
    const stats = db.getTradingStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Dad / Family Accountability Report
app.get('/api/reports/dad', (req, res) => {
  try {
    const report = db.getDadReport();
    res.json({ success: true, data: report });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: WhatsApp connection status & QR
app.get('/api/whatsapp/status', (req, res) => {
  try {
    const status = whatsapp.getStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Test / Simulate WhatsApp message from Web UI
app.post('/api/simulate', (req, res) => {
  try {
    const { message } = req.body;
    if (!message) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty' });
    }
    const reply = parser.handleMessage(message, 'Web Simulator');
    if (!reply) {
      return res.json({
        success: true,
        reply: "🛡️ [Privacy Guard] This message was ignored because it is not an expense or income.\nPhotos, videos, web links, and personal chats are never stored in the database.",
        stats: db.getStats()
      });
    }
    res.json({ success: true, reply, stats: db.getStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Start server
const server = app.listen(config.PORT, '0.0.0.0', () => {
  console.log(`\n============================================================`);
  console.log(`🚀 Student Daily Expense, Family Support & Trading Tracker!`);
  console.log(`📊 Local Web Dashboard: http://localhost:${config.PORT}`);
  console.log(`============================================================\n`);

  // Start WhatsApp Bot
  whatsapp.startWhatsAppBot();
});

server.on('error', (err) => {
  console.error('[HTTP Server Error]:', err);
});
