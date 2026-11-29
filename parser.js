// parser.js - Strict natural language parsing for Student Expenses, Family Support, Trading & Udhar Tracker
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

  // 2. REJECT if message is too long (normal expense messages are short)
  if (text.length > 140) {
    return false;
  }

  // 3. REJECT if multiple lines / paragraphs
  if (text.split('\n').length > 3) {
    return false;
  }

  const lower = text.toLowerCase().trim();

  // 4. ALLOW recognized commands
  const commands = [
    'help', '?', 'bal', 'balance', 'wallet', 'status', 
    'today', 'month', 'summary', 'report', 'undo', 'cancel',
    'budget', 'trading', 'stocks', 'portfolio', 'udhar', 'dues', 'friends',
    'dad report', 'family report', 'report dad', 'papa report', 'dad'
  ];
  if (commands.includes(lower) || lower.startsWith('budget ') || lower.startsWith('set budget ')) {
    return true;
  }

  // 5. Must have an amount (number)
  const hasAmount = /(?:(?:rs\.?|inr|₹)\s*)?\d+(?:\.\d+)?(?:\s*k\b)?/i.test(text);
  if (!hasAmount && !lower.startsWith('settle')) {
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
    // Father, Grandfather & Family
    'father', 'dad', 'papa', 'mom', 'parents', 'grandfather', 'grandpa', 'dada', 'dadi', 'nana', 'nani', 'ajja', 'thatha', 'pocket money',
    // Trading & Investments
    'trading', 'trade', 'groww', 'zerodha', 'angel', 'upstox', 'stocks', 'invest', 'invested', 'crypto', 'portfolio', 'profit',
    // Friends Udhar & Split
    'lent', 'gave', 'borrow', 'borrowed', 'took', 'return', 'returned', 'settle', 'settled', 'udhar', 'due', 'dues',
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

  // Check for standard number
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
    if (/grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/.test(lower)) {
      return 'Grandfather Support / Family Gift';
    }
    if (/father|dad|papa|mom|parents|pocket/.test(lower)) {
      return 'Father Support / Pocket Money';
    }
    if (/trading|trade|stock|groww|zerodha|profit|gain/.test(lower)) {
      return 'Trading Profits / Gains';
    }
    if (/scholarship|stipend|internship|prize/.test(lower)) {
      return 'Scholarship / Stipend';
    }
    if (/friend|borrow|return|returned|refund|lent/.test(lower)) {
      return 'Friend / Refund';
    }
    return 'Other Income';
  }

  // For EXPENSE
  if (/trading|invest|invested|stocks?|groww|zerodha|angel|upstox|crypto|shares/.test(lower)) {
    return 'Trading & Investments';
  }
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
 * Handle Udhar / Friend Split commands & patterns
 */
function handleFriendDues(text) {
  const lower = text.toLowerCase();

  // Pattern 1: Settle command: e.g. "settled rahul 200", "rahul returned 200", "settled rahul", "settle amit"
  const returnMatch = text.match(/(?:settled?|returned?)\s+([a-zA-Z]+)(?:\s+(\d+))?/i) ||
                      text.match(/([a-zA-Z]+)\s+returned(?:\s+(\d+))?/i);
  if (returnMatch) {
    const friend = returnMatch[1];
    const amount = returnMatch[2] ? parseFloat(returnMatch[2]) : null;
    const res = db.settleFriendDuesByName(friend, amount);

    if (res.settledCount > 0) {
      db.addTransaction({
        type: 'INCOME',
        amount: res.totalSettled,
        category: 'Friend / Refund',
        description: `Returned by friend: ${friend}`,
        raw_message: text
      });
      const friendSummary = db.getFriendDuesSummary();
      return `🎉 *Friend Due Settled!*
🤝 Friend: *${friend}*
💵 Amount Cleared: +${formatCurrency(res.totalSettled)}
⚖️ Net Pending with Friends: ${formatCurrency(friendSummary.netFriendBalance)}
💳 *Wallet Balance Updated:* ${formatCurrency(db.getStats().currentBalance)}`;
    }
  }

  // Pattern 2: Lent / Gave money to friend: e.g. "lent 200 rahul for lunch", "gave 500 rohit", "200 lent rahul"
  const lentMatch = text.match(/(?:lent|gave|give|paid\s+for)\s+(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i) ||
                    text.match(/(\d+)\s+lent\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);
  if (lentMatch) {
    const amount = parseFloat(lentMatch[1]);
    const friend = lentMatch[2];
    const reason = lentMatch[3] ? lentMatch[3].trim() : 'General';

    db.addFriendDue({ friend_name: friend, type: 'LENT', amount, reason });
    db.addTransaction({
      type: 'EXPENSE',
      amount,
      category: 'Friend / Refund',
      description: `Lent to ${friend} (${reason})`,
      raw_message: text
    });

    const friendSummary = db.getFriendDuesSummary();
    const stats = db.getStats();
    return `🤝 *Money Lent to Friend Recorded!*
👤 Friend: *${friend}*
💸 Amount: -${formatCurrency(amount)}
📝 Reason: ${reason}
🟢 *${friend} owes you:* ${formatCurrency(amount)}
⚖️ *Total Pending from Friends:* ${formatCurrency(friendSummary.totalLentPending)}
💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // Pattern 3: Borrowed money from friend: e.g. "borrowed 500 amit", "took 200 from rahul"
  const borrowMatch = text.match(/(?:borrowed|took|got\s+loan)\s+(\d+)\s+(?:from\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);
  if (borrowMatch) {
    const amount = parseFloat(borrowMatch[1]);
    const friend = borrowMatch[2];
    const reason = borrowMatch[3] ? borrowMatch[3].trim() : 'General';

    db.addFriendDue({ friend_name: friend, type: 'BORROWED', amount, reason });
    db.addTransaction({
      type: 'INCOME',
      amount,
      category: 'Friend / Refund',
      description: `Borrowed from ${friend} (${reason})`,
      raw_message: text
    });

    const friendSummary = db.getFriendDuesSummary();
    const stats = db.getStats();
    return `🤝 *Money Borrowed Recorded!*
👤 Friend: *${friend}*
💵 Amount: +${formatCurrency(amount)}
📝 Reason: ${reason}
🔴 *You owe ${friend}:* ${formatCurrency(amount)}
⚖️ *Total You Owe Friends:* ${formatCurrency(friendSummary.totalBorrowedPending)}
💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  return null;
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
    return `📚 *Student Expense, Family, Trading & Udhar Tracker Guide*

*💸 Daily Expenses:*
• \`50 chai\` (or \`spent 50 tea\`)
• \`canteen 120 lunch\`
• \`rent 4500 room rent\`
• \`college fees 25000 semester fee\`
• \`books 450 engineering maths\`
• \`bus 30 to college\`

*👨‍👦 Family Income:*
• \`+5000 father\` (or \`received 5000 dad\`)
• \`+2000 grandfather\` (or \`got 2000 dada for books\`)
• \`stipend 3000\`

*📈 Trading & Investments:*
• \`invested 5000 in trading\` (or \`added 2000 zerodha\`)
• \`trading profit 1200\`
• \`trading\` - View investment portfolio summary

*🤝 Friend Udhar & Splits:*
• \`lent 200 rahul for lunch\`
• \`borrowed 500 amit\`
• \`rahul returned 200\` (or \`settled rahul\`)
• \`udhar\` - View friends dues list

*🎯 Budget & Targets:*
• \`budget 7000\` - Set monthly pocket money budget
• \`budget\` - View safe daily spend target

*📊 Reports & Check Status:*
• \`bal\` - View remaining balance & totals
• \`today\` - Today's expenses list
• \`month\` - Monthly category breakdown
• \`dad report\` - Family accountability report
• \`undo\` - Cancel last mistake`;
  }

  // 2. BALANCE command
  if (lower === 'bal' || lower === 'balance' || lower === 'wallet' || lower === 'status') {
    const stats = db.getStats();
    return `💰 *Your Financial Status*

💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}
👨‍👦 *Total from Father:* ${formatCurrency(stats.totalFatherSupport)}
👴 *Total from Grandfather:* ${formatCurrency(stats.totalGrandfatherSupport)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day (${stats.daysRemaining} days left)
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}

${stats.currentBalance >= 0 ? '✅ You have sufficient balance.' : '⚠️ Warning: Balance is negative! Check pending dues.'}`;
  }

  // 3. BUDGET command
  if (lower.startsWith('budget ') || lower.startsWith('set budget ')) {
    const numMatch = lower.match(/\d+/);
    if (numMatch) {
      const newBudget = parseFloat(numMatch[0]);
      db.setSetting('monthly_budget', newBudget);
      const stats = db.getStats();
      return `🎯 *Monthly Budget Updated to ${formatCurrency(newBudget)}!*

💸 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)} (${stats.budgetUsedPercent}%)
💰 *Remaining Budget:* ${formatCurrency(stats.budgetRemaining)}
📅 *Days Remaining:* ${stats.daysRemaining} days
💡 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day`;
    }
  }

  if (lower === 'budget') {
    const stats = db.getStats();
    return `🎯 *Monthly Budget & Safe Spend Target*

📊 *Monthly Budget:* ${formatCurrency(stats.monthlyBudget)}
💸 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)} (${stats.budgetUsedPercent}% used)
💰 *Remaining Budget:* ${formatCurrency(stats.budgetRemaining)}
📅 *Days Left in Month:* ${stats.daysRemaining} days
💡 *Safe Daily Spend Allowance:* ${formatCurrency(stats.safeDailySpend)}/day

${stats.budgetRemaining > 0 ? '👍 Keep spending under ' + formatCurrency(stats.safeDailySpend) + ' today to stay within budget!' : '⚠️ Budget exceeded for this month! Spend carefully.'}`;
  }

  // 4. TRADING command
  if (lower === 'trading' || lower === 'stocks' || lower === 'portfolio') {
    const trading = db.getTradingStats();
    return `📈 *Trading & Investment Portfolio*

🏦 *Total Capital Invested:* ${formatCurrency(trading.totalInvested)}
🎉 *Total Profits / Gains:* +${formatCurrency(trading.totalProfits)}
💼 *Net Trading Capital:* ${formatCurrency(trading.netTradingCapital)}
📅 *Invested This Month:* ${formatCurrency(trading.investedThisMonth)}
💵 *Profits This Month:* ${formatCurrency(trading.profitsThisMonth)}`;
  }

  // 5. UDHAR / DUES command
  if (lower === 'udhar' || lower === 'dues' || lower === 'friends') {
    const summary = db.getFriendDuesSummary();
    if (summary.friends.length === 0) {
      return `🤝 *Friends Udhar Tracker:* No pending dues! All settled.`;
    }

    let list = '';
    for (const f of summary.friends) {
      if (f.net > 0) {
        list += `🟢 *${f.friend_name}:* owes you ${formatCurrency(f.net)}\n`;
      } else if (f.net < 0) {
        list += `🔴 *${f.friend_name}:* you owe ${formatCurrency(Math.abs(f.net))}\n`;
      }
    }

    return `🤝 *Friends Udhar & Dues Tracker*

${list}
────────────────────────
🟢 *Total to Receive:* ${formatCurrency(summary.totalLentPending)}
🔴 *Total to Pay:* ${formatCurrency(summary.totalBorrowedPending)}
⚖️ *Net Friend Balance:* ${formatCurrency(summary.netFriendBalance)}`;
  }

  // 6. DAD / FAMILY ACCOUNTABILITY REPORT command
  if (lower === 'dad report' || lower === 'family report' || lower === 'report dad' || lower === 'papa report' || lower === 'dad') {
    const report = db.getDadReport();
    let catList = '';
    for (const c of report.categories) {
      catList += `• *${c.category}:* ${formatCurrency(c.total)}\n`;
    }

    return `👨‍👦 *Student Family Accountability Report*
📅 *Period:* ${report.monthName}
────────────────────────
📥 *Family Support Received:*
• Father: ${formatCurrency(report.fatherThisMonth)}
• Grandfather: ${formatCurrency(report.grandFatherThisMonth)}
💰 *Total Family Support:* ${formatCurrency(report.totalFamilySupportThisMonth)}
────────────────────────
📤 *Expenditures:*
${catList || 'No expenses recorded yet.'}
────────────────────────
💸 *Total Spent This Month:* ${formatCurrency(report.spentThisMonth)}
💳 *Remaining Wallet Balance:* ${formatCurrency(report.currentBalance)}
${report.tradingInvested > 0 ? `📈 *Invested in Trading:* ${formatCurrency(report.tradingInvested)}\n` : ''}────────────────────────
✅ *All records verified safely in local database.*`;
  }

  // 7. TODAY command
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

  // 8. MONTH / SUMMARY command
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
👴 *Grandfather Support (This Month):* ${formatCurrency(stats.grandFatherThisMonth)}
💵 *Total Income (This Month):* ${formatCurrency(stats.incomeThisMonth)}
💸 *Total Expenses (This Month):* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day
💳 *Remaining Wallet Balance:* ${formatCurrency(stats.currentBalance)}

📁 *Expense Breakdown by Category:*
${breakdownStr}`;
  }

  // 9. UNDO command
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

  // 10. Check for Friend Udhar Actions first (Lent / Borrowed / Settled)
  const friendResult = handleFriendDues(text);
  if (friendResult) {
    return friendResult;
  }

  // 11. DETECT GENERAL TRANSACTION (Income, Expense, Trading, Family)
  const isGrandfather = /grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/i.test(text);
  const isFather = /father|dad|papa|mom/i.test(text) && !/gave|given|spent|paid/i.test(text);
  const isTradingGain = /trading\s+profit|trading\s+gain|stock\s+profit|\+.*trading/i.test(text);

  const isIncome = (
    text.startsWith('+') ||
    /\b(received|got|credited|income|stipend|salary|scholarship|profit)\b/i.test(text) ||
    isFather ||
    isGrandfather ||
    isTradingGain
  );

  const type = isIncome ? 'INCOME' : 'EXPENSE';

  // Extract amount
  const extracted = extractAmount(text);
  if (!extracted) {
    return null;
  }

  const { amount, matchedStr } = extracted;

  // Extract note/description
  let description = text
    .replace(matchedStr, '')
    .replace(/^[+-/#]/, '')
    .replace(/\b(spent|paid|received|got|for|on|rs|inr)\b/gi, '')
    .trim();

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
👨‍👦 *Total Father Support:* ${formatCurrency(stats.totalFatherSupport)}
${stats.totalGrandfatherSupport > 0 ? `👴 *Total Grandfather Support:* ${formatCurrency(stats.totalGrandfatherSupport)}\n` : ''}💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}`;
  } else {
    return `✅ *Expense Recorded!*
💸 *Amount:* -${formatCurrency(amount)}
📁 *Category:* ${category}
📝 *Note:* ${description}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
💡 *Safe Spend Left Today:* ${formatCurrency(stats.safeDailySpend)}/day
💳 *Remaining Balance:* ${formatCurrency(stats.currentBalance)}`;
  }
}

module.exports = {
  cleanText,
  formatCurrency,
  extractAmount,
  detectCategory,
  handleFriendDues,
  isFinancialIntent,
  handleMessage
};
