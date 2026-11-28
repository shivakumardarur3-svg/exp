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
  console.log(`🚀 Student Daily Expense & Father Support Tracker Running!`);
  console.log(`📊 Local Web Dashboard: http://localhost:${config.PORT}`);
  console.log(`============================================================\n`);

  // Start WhatsApp Bot
  whatsapp.startWhatsAppBot();
});

server.on('error', (err) => {
  console.error('[HTTP Server Error]:', err);
});
