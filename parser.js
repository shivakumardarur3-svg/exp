// parser.js - Strict natural language parsing for Student Expenses & Father Support
const config = require('./config');
const db = require('./db');

/**
 * Clean & normalize text
 */
function cleanText(text) {
  return (text || '').trim();
}

/**
 * Format currency with Indian comma grouping (e.g., ₹1,25,000)
 */
function formatCurrency(amount) {
  const val = Number(amount) || 0;
  const prefix = val < 0 ? '-' : '';
  const num = Math.abs(val);
  return `${prefix}${config.CURRENCY_SYMBOL}${num.toLocaleString('en-IN')}`;
}

/**
 * Check if a message is strictly a financial expense/income or command.
 * Rejects photos, videos, web links, personal chats, and random text.
 */
function isFinancialIntent(text) {
  if (!text) return false;

  // 1. REJECT if contains any web link or URL
  if (/https?:\/\/|www\.|\.com|\.org|\.net|\.in\/|\.io|\.app/i.test(text)) {
    return false;
  }

  // 2. REJECT if message is too long (normal expense messages are short, like '50 chai' or 'rent 4500')
  if (text.length > 120) {
    return false;
  }

  // 3. REJECT if multiple lines / paragraphs (e.g. forwarded job notices, news)
  if (text.split('\n').length > 3) {
    return false;
  }

  const lower = text.toLowerCase().trim();

  // 4. ALLOW recognized commands
  const commands = ['help', '?', 'bal', 'balance', 'wallet', 'status', 'today', 'month', 'summary', 'report', 'undo', 'cancel'];
  if (commands.includes(lower)) {
    return true;
  }

  // 5. Must have an amount (number)
  const hasAmount = /(?:(?:rs\.?|inr|₹)\s*)?\d+(?:\.\d+)?(?:\s*k\b)?/i.test(text);
  if (!hasAmount) {
    return false;
  }

  // 6. Explicit prefix like +5000, -50, #50, /5000, ₹50, rs 100
  if (text.startsWith('+') || text.startsWith('-') || text.startsWith('#') || text.startsWith('/')) {
    return true;
  }

  // 7. Explicit financial verbs & categories
  const financialKeywords = [
    // Verbs
    'spent', 'paid', 'spend', 'buy', 'bought', 'cost', 'credited', 'received', 'got', 'stipend', 'scholarship',
    // Father & Family
    'father', 'dad', 'papa', 'mom', 'parents', 'pocket money',
    // Room Rent
    'rent', 'room', 'hostel', 'pg', 'landlord', 'flat',
    // College & Benchmarks
    'fee', 'fees', 'college', 'exam', 'tuition', 'semester', 'admission',
    // Food & Mess
    'food', 'mess', 'lunch', 'dinner', 'breakfast', 'tea', 'chai', 'coffee', 'canteen', 'snack', 'samosa', 'maggi', 'dosa', 'biryani', 'swiggy', 'zomato',
    // Study
    'book', 'books', 'xerox', 'photocopy', 'print', 'notes', 'record', 'pen', 'stationery', 'project', 'benchmark',
    // Commute
    'bus', 'auto', 'rickshaw', 'metro', 'train', 'petrol', 'fuel', 'cab', 'ola', 'uber', 'rapido', 'ticket', 'pass',
    // Personal Utilities
    'recharge', 'wifi', 'haircut', 'laundry', 'medicine', 'tablet', 'clinic', 'doctor'
  ];

  return financialKeywords.some(kw => lower.includes(kw));
}

/**
 * Extract amount from text (e.g., 50, 5000, 25k, 1.5k, rs 500, ₹1000)
 */
function extractAmount(text) {
  // Check for 'k' notation like 25k, 1.5k
  const kMatch = text.match(/(?:(?:rs\.?|inr|₹)\s*)?(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) {
    return {
      amount: parseFloat(kMatch[1]) * 1000,
      matchedStr: kMatch[0]
    };
  }

  // Check for standard number (with optional rs/₹ prefix or suffix)
  const numMatch = text.match(/(?:(?:rs\.?|inr|₹)\s*)?(\d+(?:\.\d+)?)/i);
  if (numMatch) {
    const val = parseFloat(numMatch[1]);
    if (!isNaN(val) && val > 0) {
      return {
        amount: val,
        matchedStr: numMatch[0]
      };
    }
  }

  return null;
}

/**
 * Detect category based on description and keywords
 */
function detectCategory(text, type) {
  const lower = text.toLowerCase();

  if (type === 'INCOME') {
    if (lower.includes('father') || lower.includes('dad') || lower.includes('papa') || lower.includes('pocket') || lower.includes('home') || lower.includes('mom') || lower.includes('parents')) {
      return 'Father Support / Pocket Money';
    }
    if (lower.includes('scholarship') || lower.includes('stipend') || lower.includes('internship') || lower.includes('prize')) {
      return 'Scholarship / Stipend';
    }
    if (lower.includes('friend') || lower.includes('borrow') || lower.includes('return') || lower.includes('refund')) {
      return 'Friend / Refund';
    }
    return 'Other Income';
  }

  // For EXPENSE
  if (/fee|fees|college|exam|tuition|semester|admission|id card|fine|penalty/.test(lower)) {
    return 'College Fees & Exams';
  }
  if (/rent|room|hostel|pg|landlord|owner|flat|electricity|room rent/.test(lower)) {
    return 'Room Rent & Stay';
  }
  if (/food|mess|lunch|dinner|breakfast|tea|chai|coffee|canteen|snack|samosa|maggi|biscuit|swiggy|zomato|hotel|restaurant|egg|milk|fruits|juice|water|dosa|biryani|roti/.test(lower)) {
    return 'Food & Mess';
  }
  if (/book|books|study|xerox|photocopy|print|notes|record|pen|stationery|pencil|calculator|lab|project|assignment|drawing|benchmark/.test(lower)) {
    return 'College Work & Study';
  }
  if (/bus|auto|rickshaw|metro|train|petrol|fuel|diesel|bike|cab|uber|ola|rapido|ticket|pass/.test(lower)) {
    return 'Travel & Transport';
  }
  if (/recharge|wifi|net|internet|haircut|clothes|shopping|movie|laundry|soap|shampoo|gym|watch|shoe/.test(lower)) {
    return 'Personal & Utilities';
  }
  if (/medicine|tablet|doctor|hospital|clinic|pharmacy|medical|syrup|bandage|fever|cough/.test(lower)) {
    return 'Medical & Health';
  }

  return 'Other Expense';
}

/**
 * Parse incoming WhatsApp message and execute appropriate action
 * Returns response message string, or NULL if message is not an expense/command.
 */
function handleMessage(rawText, source = 'WhatsApp') {
  const text = cleanText(rawText);
  if (!text) return null;

  // Check if message is strictly financial or command
  if (!isFinancialIntent(text)) {
    return null; // Silently ignore non-expense messages, links, media, chats!
  }

  const lower = text.toLowerCase();

  // 1. HELP command
  if (lower === 'help' || lower === '?') {
    return `📚 *Student Expense & Father Tracker Guide*

*Quick Expense Examples:*
• \`50 chai\` (or \`spent 50 tea\`)
• \`canteen 120 lunch\`
• \`rent 4500 room rent for nov\`
• \`college fees 25000 semester fee\`
• \`bus 30 to college\`
• \`books 450 engineering maths\`
• \`recharge 299 jio\`

*Father Support / Income Examples:*
• \`+5000 father\`
• \`received 5000 from dad for mess and rent\`
• \`got 10000 father for college fee\`
• \`stipend 3000\`

*Reports & Check Status:*
• \`bal\` or \`balance\` - View remaining balance & totals
• \`today\` - Today's expenses list
• \`month\` or \`summary\` - Current month category breakdown
• \`undo\` - Cancel last entered mistake
• \`help\` - Show this message`;
  }

  // 2. BALANCE command
  if (lower === 'bal' || lower === 'balance' || lower === 'wallet' || lower === 'status') {
    const stats = db.getStats();
    return `💰 *Your Financial Status*

💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}
👨‍👦 *Total from Father:* ${formatCurrency(stats.totalFatherSupport)}
💵 *Father Support (This Month):* ${formatCurrency(stats.fatherThisMonth)}
📉 *Total Spent (This Month):* ${formatCurrency(stats.spentThisMonth)}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}

${stats.currentBalance >= 0 ? '✅ You have sufficient balance.' : '⚠️ Warning: Balance is negative! Check pending dues.'}`;
  }

  // 3. TODAY command
  if (lower === 'today') {
    const txs = db.getTransactions({
      startDate: new Date().toISOString().split('T')[0],
      limit: 50
    });
    if (txs.length === 0) {
      return `📅 *Today's Expenses:* No expenses recorded yet today!`;
    }
    let totalSpent = 0;
    let list = '';
    for (const t of txs) {
      if (t.type === 'EXPENSE') {
        totalSpent += t.amount;
        list += `• ${formatCurrency(t.amount)} - ${t.description || t.category}\n`;
      } else {
        list += `• [Income] +${formatCurrency(t.amount)} - ${t.description || t.category}\n`;
      }
    }
    return `📅 *Today's Transactions:*\n\n${list}\n💸 *Total Spent Today:* ${formatCurrency(totalSpent)}`;
  }

  // 4. MONTH / SUMMARY command
  if (lower === 'month' || lower === 'summary' || lower === 'report') {
    const stats = db.getStats();
    let breakdownStr = '';
    if (stats.categoryExpensesMonth.length === 0) {
      breakdownStr = 'No expenses recorded this month yet.';
    } else {
      for (const cat of stats.categoryExpensesMonth) {
        breakdownStr += `• *${cat.category}:* ${formatCurrency(cat.total)} (${cat.count} txns)\n`;
      }
    }

    return `📊 *Monthly Financial Summary*

👨‍👦 *Father Support (This Month):* ${formatCurrency(stats.fatherThisMonth)}
💵 *Total Income (This Month):* ${formatCurrency(stats.incomeThisMonth)}
💸 *Total Expenses (This Month):* ${formatCurrency(stats.spentThisMonth)}
💳 *Remaining Wallet Balance:* ${formatCurrency(stats.currentBalance)}

📁 *Expense Breakdown by Category:*
${breakdownStr}`;
  }

  // 5. UNDO command
  if (lower === 'undo' || lower === 'cancel') {
    const undone = db.undoLastTransaction();
    if (!undone) {
      return `❌ No previous transaction found to undo.`;
    }
    const stats = db.getStats();
    return `🗑️ *Transaction Deleted!*
Reverted: ${undone.type === 'INCOME' ? '+' : '-'}${formatCurrency(undone.amount)} (${undone.description || undone.category})
💰 *Updated Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 6. DETECT TRANSACTION (Income or Expense)
  const isIncome = (
    text.startsWith('+') ||
    /\b(received|got|credited|income|stipend|salary|scholarship)\b/i.test(text) ||
    (/\b(father|dad|papa|mom)\b/i.test(text) && !/\b(gave|given|spent|paid)\b/i.test(text))
  );

  const type = isIncome ? 'INCOME' : 'EXPENSE';

  // Extract amount
  const extracted = extractAmount(text);
  if (!extracted) {
    return null;
  }

  const { amount, matchedStr } = extracted;

  // Extract note/description by removing the matched amount and symbols
  let description = text
    .replace(matchedStr, '')
    .replace(/^[+-/#]/, '')
    .replace(/\b(spent|paid|received|got|for|on|rs|inr)\b/gi, '')
    .trim();

  // If description is empty, use category as description
  const category = detectCategory(text, type);
  if (!description) {
    description = category;
  }

  // Insert into SQLite database
  db.addTransaction({
    type,
    amount,
    category,
    description,
    source,
    raw_message: text
  });

  const stats = db.getStats();

  if (type === 'INCOME') {
    return `🎉 *Money Received Recorded!*
💵 *Amount:* +${formatCurrency(amount)}
📁 *Category:* ${category}
📝 *Note:* ${description}
👨‍👦 *Total from Father:* ${formatCurrency(stats.totalFatherSupport)}
💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}`;
  } else {
    return `✅ *Expense Recorded!*
💸 *Amount:* -${formatCurrency(amount)}
📁 *Category:* ${category}
📝 *Note:* ${description}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
💳 *Remaining Balance:* ${formatCurrency(stats.currentBalance)}`;
  }
}

module.exports = {
  cleanText,
  formatCurrency,
  extractAmount,
  detectCategory,
  isFinancialIntent,
  handleMessage
};
