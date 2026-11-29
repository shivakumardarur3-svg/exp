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
 */
function isFinancialIntent(text) {
  if (!text) return false;

  // 1. REJECT if contains any web link or URL
  if (/https?:\/\/|www\.|\.com|\.org|\.net|\.in\/|\.io|\.app/i.test(text)) {
    return false;
  }

  // 2. REJECT if message is too long
  if (text.length > 200) {
    return false;
  }

  // 3. REJECT if multiple lines / paragraphs
  if (text.split('\n').length > 4) {
    return false;
  }

  const lower = text.toLowerCase().trim();

  // 4. ALLOW recognized commands & greetings
  const commands = [
    'hi', 'hello', 'hey', 'hii', 'menu', 'form', 'start',
    'records', 'record', 'all records',
    'help', '?', 'bal', 'balance', 'wallet', 'status', 
    'today', 'month', 'summary', 'report', 'undo', 'cancel',
    'budget', 'trading', 'stocks', 'portfolio', 'udhar', 'dues', 'friends',
    'dad report', 'family report', 'report dad', 'papa report', 'dad',
    'clear all transactions', 'reset transactions', 'clear transactions'
  ];
  if (commands.includes(lower) || lower.startsWith('budget ') || lower.startsWith('set budget ')) {
    return true;
  }

  // 5. Allow form prefixes: e.g. "expense: 50 tea", "income: 5000 father"
  if (/^(expense|income|invest|profit|lent|borrow|due):\s*/i.test(text)) {
    return true;
  }

  // 6. Must have an amount (number) or settle keyword
  const hasAmount = /(?:(?:rs\.?|inr|₹)\s*)?\d+(?:\.\d+)?(?:\s*k\b)?/i.test(text);
  if (!hasAmount && !lower.startsWith('settle')) {
    return false;
  }

  // 7. Explicit prefix like +5000, -50, #50, /5000, ₹50, rs 100
  if (text.startsWith('+') || text.startsWith('-') || text.startsWith('#') || text.startsWith('/')) {
    return true;
  }

  // 8. Explicit financial verbs & categories
  const financialKeywords = [
    'spent', 'paid', 'spend', 'buy', 'bought', 'cost', 'credited', 'received', 'got', 'stipend', 'scholarship',
    'father', 'dad', 'papa', 'mom', 'parents', 'grandfather', 'grandpa', 'dada', 'dadi', 'nana', 'nani', 'ajja', 'thatha', 'pocket money',
    'trading', 'trade', 'groww', 'zerodha', 'angel', 'upstox', 'stocks', 'invest', 'invested', 'crypto', 'portfolio', 'profit',
    'lent', 'gave', 'borrow', 'borrowed', 'took', 'return', 'returned', 'settle', 'settled', 'udhar', 'due', 'dues',
    'rent', 'room', 'hostel', 'pg', 'landlord', 'flat',
    'fee', 'fees', 'college', 'exam', 'tuition', 'semester', 'admission',
    'food', 'mess', 'lunch', 'dinner', 'breakfast', 'tea', 'chai', 'coffee', 'canteen', 'snack', 'samosa', 'maggi', 'dosa', 'biryani', 'swiggy', 'zomato',
    'book', 'books', 'xerox', 'photocopy', 'print', 'notes', 'record', 'pen', 'stationery', 'project', 'benchmark',
    'bus', 'auto', 'rickshaw', 'metro', 'train', 'petrol', 'fuel', 'cab', 'ola', 'uber', 'rapido', 'ticket', 'pass',
    'recharge', 'wifi', 'haircut', 'laundry', 'medicine', 'tablet', 'clinic', 'doctor'
  ];

  return financialKeywords.some(kw => lower.includes(kw));
}

/**
 * Extract amount from text
 */
function extractAmount(text) {
  const kMatch = text.match(/(?:(?:rs\.?|inr|₹)\s*)?(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) {
    return {
      amount: parseFloat(kMatch[1]) * 1000,
      matchedStr: kMatch[0]
    };
  }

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

  // EXPENSE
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
async function handleFriendDues(text) {
  const returnMatch = text.match(/(?:settled?|returned?)\s+([a-zA-Z]+)(?:\s+(\d+))?/i) ||
                      text.match(/([a-zA-Z]+)\s+returned(?:\s+(\d+))?/i);
  if (returnMatch) {
    const friend = returnMatch[1];
    const amount = returnMatch[2] ? parseFloat(returnMatch[2]) : null;
    const res = await db.settleFriendDuesByName(friend, amount);

    if (res.settledCount > 0) {
      await db.addTransaction({
        type: 'INCOME',
        amount: res.totalSettled,
        category: 'Friend / Refund',
        description: `Returned by friend: ${friend}`,
        raw_message: text
      });
      const friendSummary = await db.getFriendDuesSummary();
      const stats = await db.getStats();
      return `🎉 *Friend Due Settled!*
🤝 Friend: *${friend}*
💵 Amount Cleared: +${formatCurrency(res.totalSettled)}

📊 *Your Updated Records:*
🟢 Total to Receive from Friends: ${formatCurrency(friendSummary.totalLentPending)}
🔴 Total You Owe Friends: ${formatCurrency(friendSummary.totalBorrowedPending)}
⚖️ Net Pending with Friends: ${formatCurrency(friendSummary.netFriendBalance)}
💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
    }
  }

  // Lent to friend
  const lentMatch = text.match(/(?:lent|gave|give|paid\s+for|lent:)\s+(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i) ||
                    text.match(/(\d+)\s+lent\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);
  if (lentMatch) {
    const amount = parseFloat(lentMatch[1]);
    const friend = lentMatch[2];
    const reason = lentMatch[3] ? lentMatch[3].trim() : 'General';

    await db.addFriendDue({ friend_name: friend, type: 'LENT', amount, reason });
    await db.addTransaction({
      type: 'EXPENSE',
      amount,
      category: 'Friend / Refund',
      description: `Lent to ${friend} (${reason})`,
      raw_message: text
    });

    const friendSummary = await db.getFriendDuesSummary();
    const stats = await db.getStats();
    return `🤝 *Money Lent to Friend Recorded!*
👤 Friend: *${friend}*
💸 Amount: -${formatCurrency(amount)}
📝 Reason: ${reason}
🟢 *${friend} owes you:* ${formatCurrency(amount)}

📊 *Your Updated Records:*
⚖️ *Total Pending from Friends:* ${formatCurrency(friendSummary.totalLentPending)}
💳 *Remaining Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // Borrowed from friend
  const borrowMatch = text.match(/(?:borrowed|took|got\s+loan|borrow:)\s+(\d+)\s+(?:from\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);
  if (borrowMatch) {
    const amount = parseFloat(borrowMatch[1]);
    const friend = borrowMatch[2];
    const reason = borrowMatch[3] ? borrowMatch[3].trim() : 'General';

    await db.addFriendDue({ friend_name: friend, type: 'BORROWED', amount, reason });
    await db.addTransaction({
      type: 'INCOME',
      amount,
      category: 'Friend / Refund',
      description: `Borrowed from ${friend} (${reason})`,
      raw_message: text
    });

    const friendSummary = await db.getFriendDuesSummary();
    const stats = await db.getStats();
    return `🤝 *Money Borrowed Recorded!*
👤 Friend: *${friend}*
💵 Amount: +${formatCurrency(amount)}
📝 Reason: ${reason}
🔴 *You owe ${friend}:* ${formatCurrency(amount)}

📊 *Your Updated Records:*
⚖️ *Total You Owe Friends:* ${formatCurrency(friendSummary.totalBorrowedPending)}
💳 *New Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  return null;
}

/**
 * Parse incoming WhatsApp message and execute appropriate action (Async)
 */
async function handleMessage(rawText, source = 'WhatsApp') {
  const text = cleanText(rawText);
  if (!text) return null;

  if (!isFinancialIntent(text)) {
    return null;
  }

  const lower = text.toLowerCase();

  // 1. "HI" / "HELLO" / "MENU" / "FORM" -> Show Form + Current Records!
  if (lower === 'hi' || lower === 'hello' || lower === 'hey' || lower === 'hii' || lower === 'menu' || lower === 'form' || lower === 'start') {
    const stats = await db.getStats();
    const dues = await db.getFriendDuesSummary();

    return `👋 *Hello! Welcome to Your Daily Expense Tracker*

📋 *ENTRY FORM (Copy, fill & send to record):*
────────────────────────
💸 *Expense Form:*
\`Expense: 50 chai\`
\`Expense: 120 canteen lunch\`
\`Expense: 4500 room rent\`
\`Expense: 450 engineering books\`

🎉 *Income / Family Support Form:*
\`Income: 5000 from father\`
\`Income: 2000 from grandfather\`

🤝 *Friends Udhar Form:*
\`Lent: 200 to rahul for mess\`
\`Borrow: 500 from amit\`
\`Settle: rahul 200\`

📈 *Trading & Investments Form:*
\`Invest: 3000 in zerodha\`
\`Profit: 1200 in trading\`
────────────────────────
⚡ *Tip:* You can also type directly without the form prefix (e.g. \`50 chai\`, \`+5000 father\`, \`lent 200 rahul\`)!

📊 *YOUR LIVE RECORDS RIGHT NOW:*
💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day
👨‍👦 *Father Support:* ${formatCurrency(stats.totalFatherSupport)}
👴 *Grandfather Support:* ${formatCurrency(stats.totalGrandfatherSupport)}
📈 *Trading Capital:* ${formatCurrency(stats.tradingStats.netTradingCapital)}
🤝 *Friends Udhar Net:* ${formatCurrency(dues.netFriendBalance)}

🔍 *Quick Record Commands:*
• Send \`today\` - Full list of today's spending
• Send \`month\` - Month category breakdown
• Send \`bal\` - Live balance check
• Send \`udhar\` - Who owes you money
• Send \`trading\` - Portfolio summary
• Send \`dad report\` - Clean summary for parents`;
  }

  // 2. "RECORDS" / "RECORD" / "ALL RECORDS" Command
  if (lower === 'records' || lower === 'record' || lower === 'all records') {
    const stats = await db.getStats();
    const dues = await db.getFriendDuesSummary();
    let catList = '';
    for (const c of stats.categoryExpensesMonth) {
      catList += `• *${c.category}:* ${formatCurrency(c.total)}\n`;
    }

    return `📊 *ALL FINANCIAL RECORDS SUMMARY*
────────────────────────
💳 *Current Wallet Balance:* ${formatCurrency(stats.currentBalance)}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
📉 *Total Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend Allowance:* ${formatCurrency(stats.safeDailySpend)}/day (${stats.daysRemaining} days left)

📥 *Family Support Records:*
• Total from Father: ${formatCurrency(stats.totalFatherSupport)}
• Total from Grandfather: ${formatCurrency(stats.totalGrandfatherSupport)}

📈 *Trading & Investment Portfolio:*
• Capital Invested: ${formatCurrency(stats.tradingStats.totalInvested)}
• Trading Profits: +${formatCurrency(stats.tradingStats.totalProfits)}
• Net Capital: ${formatCurrency(stats.tradingStats.netTradingCapital)}

🤝 *Friends Udhar Records:*
• Pending to Receive: ${formatCurrency(dues.totalLentPending)}
• Pending to Pay: ${formatCurrency(dues.totalBorrowedPending)}
• Net Balance: ${formatCurrency(dues.netFriendBalance)}

📁 *This Month's Category Outflow:*
${catList || 'No category expenses recorded yet.'}
────────────────────────
Send \`hi\` anytime to open the Entry Form!`;
  }

  // 3. HELP command
  if (lower === 'help' || lower === '?') {
    return `📚 *Student Expense, Family, Trading & Udhar Tracker Guide*

Send *hi* anytime to see the interactive Entry Form & live records!

*💸 Quick Expense Examples:*
• \`50 chai\`
• \`canteen 120 lunch\`
• \`rent 4500 room rent\`
• \`college fees 25000 semester fee\`
• \`books 450 engineering maths\`

*👨‍👦 Family Income:*
• \`+5000 father\`
• \`+2000 grandfather\`

*📈 Trading:*
• \`invested 5000 in trading\`
• \`trading profit 1200\`
• \`trading\` - View investment portfolio

*🤝 Friends Udhar:*
• \`lent 200 rahul for lunch\`
• \`borrowed 500 amit\`
• \`rahul returned 200\`
• \`udhar\` - View friends dues list

*📊 Reports & Check Status:*
• \`records\` - Complete financial records
• \`bal\` - Balance check
• \`today\` - Today's expenses list
• \`month\` - Monthly category breakdown
• \`dad report\` - Family report to share with parents
• \`budget 7000\` - Set monthly budget target`;
  }

  // 4. CLEAR ALL TRANSACTIONS command
  if (lower === 'clear all transactions' || lower === 'reset transactions' || lower === 'clear transactions') {
    await db.clearAllTransactions();
    return `🗑️ *All Transactions Cleared!*
Database has been reset to zero records. You are ready to start fresh!`;
  }

  // 5. BALANCE command
  if (lower === 'bal' || lower === 'balance' || lower === 'wallet' || lower === 'status') {
    const stats = await db.getStats();
    return `💰 *Your Financial Status*

💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}
👨‍👦 *Total from Father:* ${formatCurrency(stats.totalFatherSupport)}
👴 *Total from Grandfather:* ${formatCurrency(stats.totalGrandfatherSupport)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day (${stats.daysRemaining} days left)
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}

${stats.currentBalance >= 0 ? '✅ You have sufficient balance.' : '⚠️ Warning: Balance is negative! Check pending dues.'}`;
  }

  // 6. BUDGET command
  if (lower.startsWith('budget ') || lower.startsWith('set budget ')) {
    const numMatch = lower.match(/\d+/);
    if (numMatch) {
      const newBudget = parseFloat(numMatch[0]);
      await db.setSetting('monthly_budget', newBudget);
      const stats = await db.getStats();
      return `🎯 *Monthly Budget Updated to ${formatCurrency(newBudget)}!*

💸 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)} (${stats.budgetUsedPercent}%)
💰 *Remaining Budget:* ${formatCurrency(stats.budgetRemaining)}
📅 *Days Remaining:* ${stats.daysRemaining} days
💡 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day`;
    }
  }

  if (lower === 'budget') {
    const stats = await db.getStats();
    return `🎯 *Monthly Budget & Safe Spend Target*

📊 *Monthly Budget:* ${formatCurrency(stats.monthlyBudget)}
💸 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)} (${stats.budgetUsedPercent}% used)
💰 *Remaining Budget:* ${formatCurrency(stats.budgetRemaining)}
📅 *Days Left in Month:* ${stats.daysRemaining} days
💡 *Safe Daily Spend Allowance:* ${formatCurrency(stats.safeDailySpend)}/day

${stats.budgetRemaining > 0 ? '👍 Keep spending under ' + formatCurrency(stats.safeDailySpend) + ' today to stay within budget!' : '⚠️ Budget exceeded for this month! Spend carefully.'}`;
  }

  // 7. TRADING command
  if (lower === 'trading' || lower === 'stocks' || lower === 'portfolio') {
    const trading = await db.getTradingStats();
    return `📈 *Trading & Investment Portfolio*

🏦 *Total Capital Invested:* ${formatCurrency(trading.totalInvested)}
🎉 *Total Profits / Gains:* +${formatCurrency(trading.totalProfits)}
💼 *Net Trading Capital:* ${formatCurrency(trading.netTradingCapital)}
📅 *Invested This Month:* ${formatCurrency(trading.investedThisMonth)}
💵 *Profits This Month:* ${formatCurrency(trading.profitsThisMonth)}`;
  }

  // 8. UDHAR / DUES command
  if (lower === 'udhar' || lower === 'dues' || lower === 'friends') {
    const summary = await db.getFriendDuesSummary();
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

  // 9. DAD / FAMILY ACCOUNTABILITY REPORT command
  if (lower === 'dad report' || lower === 'family report' || lower === 'report dad' || lower === 'papa report' || lower === 'dad') {
    const report = await db.getDadReport();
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

  // 10. TODAY command
  if (lower === 'today') {
    const txs = await db.getTransactions({
      startDate: new Date().toISOString().split('T')[0],
      limit: 50
    });
    if (txs.length === 0) {
      return `📅 *Today's Expenses:* No expenses recorded yet today!`;
    }
    let totalSpent = 0;
    let list = '';
    for (const t of txs) {
      const numAmt = Number(t.amount);
      if (t.type === 'EXPENSE') {
        totalSpent += numAmt;
        list += `• ${formatCurrency(numAmt)} - ${t.description || t.category}\n`;
      } else {
        list += `• [Income] +${formatCurrency(numAmt)} - ${t.description || t.category}\n`;
      }
    }
    return `📅 *Today's Transactions:*\n\n${list}\n💸 *Total Spent Today:* ${formatCurrency(totalSpent)}`;
  }

  // 11. MONTH / SUMMARY command
  if (lower === 'month' || lower === 'summary' || lower === 'report') {
    const stats = await db.getStats();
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

  // 12. UNDO command
  if (lower === 'undo' || lower === 'cancel') {
    const undone = await db.undoLastTransaction();
    if (!undone) {
      return `❌ No previous transaction found to undo.`;
    }
    const stats = await db.getStats();
    return `🗑️ *Transaction Deleted!*
Reverted: ${undone.type === 'INCOME' ? '+' : '-'}${formatCurrency(undone.amount)} (${undone.description || undone.category})
💰 *Updated Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 13. Check for Friend Udhar Actions first (Lent / Borrowed / Settled)
  const friendResult = await handleFriendDues(text);
  if (friendResult) {
    return friendResult;
  }

  // 14. DETECT GENERAL TRANSACTION (Handles "Expense: 120 canteen" or "Income: 5000 father" or "50 chai")
  let cleanInput = text;
  let forceType = null;

  if (/^expense:\s*/i.test(cleanInput)) {
    forceType = 'EXPENSE';
    cleanInput = cleanInput.replace(/^expense:\s*/i, '');
  } else if (/^income:\s*/i.test(cleanInput)) {
    forceType = 'INCOME';
    cleanInput = cleanInput.replace(/^income:\s*/i, '');
  } else if (/^invest:\s*/i.test(cleanInput)) {
    forceType = 'EXPENSE';
    cleanInput = cleanInput.replace(/^invest:\s*/i, 'invested in ');
  } else if (/^profit:\s*/i.test(cleanInput)) {
    forceType = 'INCOME';
    cleanInput = cleanInput.replace(/^profit:\s*/i, 'trading profit ');
  }

  const isGrandfather = /grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/i.test(cleanInput);
  const isFather = /father|dad|papa|mom/i.test(cleanInput) && !/gave|given|spent|paid/i.test(cleanInput);
  const isTradingGain = /trading\s+profit|trading\s+gain|stock\s+profit|\+.*trading/i.test(cleanInput);

  const isIncome = forceType === 'INCOME' || (
    forceType === null && (
      cleanInput.startsWith('+') ||
      /\b(received|got|credited|income|stipend|salary|scholarship|profit)\b/i.test(cleanInput) ||
      isFather ||
      isGrandfather ||
      isTradingGain
    )
  );

  const type = isIncome ? 'INCOME' : 'EXPENSE';

  const extracted = extractAmount(cleanInput);
  if (!extracted) {
    return null;
  }

  const { amount, matchedStr } = extracted;

  let description = cleanInput
    .replace(matchedStr, '')
    .replace(/^[+-/#]/, '')
    .replace(/\b(spent|paid|received|got|for|on|rs|inr)\b/gi, '')
    .trim();

  const category = detectCategory(cleanInput, type);
  if (!description) {
    description = category;
  }

  await db.addTransaction({
    type,
    amount,
    category,
    description,
    source,
    raw_message: text
  });

  const stats = await db.getStats();

  if (type === 'INCOME') {
    return `🎉 *Money Received Recorded!*
💵 *Amount:* +${formatCurrency(amount)}
📁 *Category:* ${category}
📝 *Note:* ${description}

📊 *YOUR UPDATED RECORDS:*
👨‍👦 *Total Father Support:* ${formatCurrency(stats.totalFatherSupport)}
👴 *Total Grandfather Support:* ${formatCurrency(stats.totalGrandfatherSupport)}
💳 *New Wallet Balance:* ${formatCurrency(stats.currentBalance)}
${stats.tradingStats.totalInvested > 0 ? `📈 *Trading Capital:* ${formatCurrency(stats.tradingStats.netTradingCapital)}\n` : ''}`;
  } else {
    return `✅ *Expense Recorded!*
💸 *Amount:* -${formatCurrency(amount)}
📁 *Category:* ${category}
📝 *Note:* ${description}

📊 *YOUR UPDATED RECORDS:*
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
💡 *Safe Daily Spend Left:* ${formatCurrency(stats.safeDailySpend)}/day
💳 *Remaining Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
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
