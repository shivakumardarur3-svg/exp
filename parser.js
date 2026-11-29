// parser.js - Intelligent NLP Financial Parser
// Handles Multi-Member Family, Agriculture, Crop Mandi, Health, Bank Deposits, Internal Handovers & Student Expenses
const config = require('./config');
const db = require('./db');

function formatCurrency(amount) {
  return `${config.CURRENCY_SYMBOL}${Number(amount || 0).toLocaleString('en-IN')}`;
}

/**
 * Filter non-financial messages strictly for privacy
 */
function isFinancialIntent(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return false;
  }

  const text = rawText.trim();

  // 1. REJECT if contains URLs or web links
  if (/https?:\/\/|www\.|\.com|\.org|\.net|\.in\/|\.io|\.app/i.test(text)) {
    return false;
  }

  // 2. REJECT if message is too long
  if (text.length > 220) {
    return false;
  }

  // 3. REJECT if multiple lines / paragraphs
  if (text.split('\n').length > 5) {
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
    'dad report', 'father report', 'family report',
    'agri', 'farm', 'kheti', 'crops', 'agriculture',
    'health', 'medical', 'hospital', 'doctor',
    'handover', 'handovers', 'transfer', 'transfers', 'work status',
    'family', 'members'
  ];

  if (commands.includes(lower)) {
    return true;
  }

  // 5. Allow structured form prefixes
  if (/^(expense|income|invest|profit|lent|borrow|due|work|family|personal|handover|transfer):\s*/i.test(text)) {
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

  // 8. Explicit financial verbs & categories (Student + Family + Agriculture + Medical)
  const financialKeywords = [
    // General
    'spent', 'paid', 'spend', 'buy', 'bought', 'cost', 'credited', 'received', 'got', 'stipend', 'scholarship',
    // Family
    'father', 'dad', 'papa', 'appaji', 'daddy', 'mom', 'parents', 'grandfather', 'grandpa', 'dada', 'dadi', 'nana', 'nani', 'ajja', 'thatha', 'brother', 'mother',
    // Agriculture Expenses
    'seeds', 'seed', 'beej', 'bittana', 'fertilizer', 'fertilizers', 'khata', 'urea', 'dap', 'potash', 'khad', 'gobar', 'manure',
    'pesticide', 'insecticide', 'dawa', 'aushadha', 'spray', 'fungicide',
    'tractor', 'diesel', 'ploughing', 'rotavator', 'harvester', 'tiller', 'plow',
    'coolie', 'kooli', 'labour', 'labor', 'workers', 'weeding', 'harvesting',
    'borewell', 'motor', 'pump', 'drip', 'pipe', 'starter',
    // Agriculture Income / Crops
    'cotton', 'hatti', 'kapas', 'paddy', 'bhatta', 'rice', 'jowar', 'jola', 'maize', 'corn', 'sugarcane', 'wheat',
    'mandi', 'market yard', 'apmc', 'harvest', 'crop sale', 'crop', 'vegetables', 'mirchi', 'chilli', 'onion', 'tomato',
    'milk', 'dairy', 'pm kisan', 'subsidy',
    // Banking & Handovers
    'deposit', 'deposited', 'bank', 'canara', 'gramin', 'manipur', 'manappuram', 'sbi', 'account', 'transfer', 'transferred', 'gave to', 'given to', 'handover',
    // Health & Medical
    'doctor', 'hospital', 'clinic', 'medicine', 'medicines', 'tablets', 'pharmacy', 'medical', 'injection', 'bp', 'sugar',
    // Family Needs
    'ration', 'kirana', 'groceries', 'gas cylinder', 'lpg', 'electricity', 'current bill',
    // Student & Trading
    'trading', 'trade', 'groww', 'zerodha', 'angel', 'upstox', 'stocks', 'invest', 'invested', 'crypto', 'portfolio', 'profit',
    'lent', 'gave', 'borrow', 'borrowed', 'took', 'return', 'returned', 'settle', 'settled', 'udhar', 'due', 'dues',
    'rent', 'room', 'hostel', 'pg', 'fee', 'fees', 'college', 'exam',
    'food', 'mess', 'lunch', 'dinner', 'breakfast', 'tea', 'chai', 'coffee', 'canteen', 'snack',
    'book', 'books', 'xerox', 'photocopy', 'print', 'notes',
    'bus', 'auto', 'metro', 'petrol', 'fuel', 'cab', 'ola', 'uber', 'rapido', 'ticket',
    'recharge', 'wifi'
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
 * Detect Category and Sub-Category with precision
 */
function detectCategoryAndSub(text, type, defaultMemberRole = '') {
  const lower = text.toLowerCase();

  // -------------------------------------------------------------
  // INCOME CLASSIFICATION
  // -------------------------------------------------------------
  if (type === 'INCOME') {
    // 1. Agriculture Crop Sales & Mandi
    if (/cotton|hatti|kapas/.test(lower)) {
      return { category: 'Agriculture Income / Crop Sale', subCategory: 'Cotton Sale (Hatti)' };
    }
    if (/paddy|bhatta|rice sale/.test(lower)) {
      return { category: 'Agriculture Income / Crop Sale', subCategory: 'Paddy / Rice Sale (Bhatta)' };
    }
    if (/maize|jola|corn/.test(lower)) {
      return { category: 'Agriculture Income / Crop Sale', subCategory: 'Maize / Corn Sale (Jola)' };
    }
    if (/milk|dairy/.test(lower)) {
      return { category: 'Agriculture Income / Crop Sale', subCategory: 'Dairy / Milk Sales' };
    }
    if (/pm kisan|kisan samman|krishi subsidy|dbt|subsidy/.test(lower)) {
      return { category: 'Govt Subsidy / PM-Kisan', subCategory: 'Govt Subsidy / PM-Kisan' };
    }
    if (/mandi|market yard|apmc|harvest|crop|vegetables?|mirchi|chilli|onion|tomato/.test(lower)) {
      return { category: 'Agriculture Income / Crop Sale', subCategory: 'Harvest Mandi Sale' };
    }

    // 2. Bank Deposits & Accounts
    if (/deposit|deposited|bank|canara|gramin|manipur|manappuram|sbi|fd|savings/.test(lower)) {
      return { category: 'Bank Deposit / Savings', subCategory: 'Bank Deposit Account' };
    }

    // 3. Family Internal Transfers (Money received from Father to do works)
    if (/father gave|daddy gave|appaji gave|handover|work funds|received from father/.test(lower)) {
      return { category: 'Family Internal Transfer', subCategory: 'Handover from Father' };
    }

    // 4. Grandfather Support
    if (/grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/.test(lower)) {
      return { category: 'Grandfather Support / Family Gift', subCategory: 'Family Gift' };
    }

    // 5. Father Pocket Money / Support
    if (/father|dad|papa|appaji|daddy|parents|pocket/.test(lower)) {
      return { category: 'Father Support / Pocket Money', subCategory: 'Student Pocket Money' };
    }

    // 6. Trading
    if (/trading|trade|stock|groww|zerodha|profit|gain/.test(lower)) {
      return { category: 'Trading Profits / Gains', subCategory: 'Stock / Trading Gain' };
    }

    if (/scholarship|stipend|internship|prize/.test(lower)) {
      return { category: 'Scholarship / Stipend', subCategory: 'Academic Stipend' };
    }

    if (/friend|borrow|return|returned|refund|lent/.test(lower)) {
      return { category: 'Friend / Refund', subCategory: 'Friend Refund' };
    }

    return { category: 'Other Income', subCategory: 'General Income' };
  }

  // -------------------------------------------------------------
  // EXPENSE CLASSIFICATION
  // -------------------------------------------------------------

  // 1. Agriculture & Farming
  if (/seed|seeds|beej|bittana/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Seeds (Beej)' };
  }
  if (/urea|dap|potash|khata|fertilizer|fertilizers|khad|gobar|manure/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Fertilizers (Urea / DAP / Khata)' };
  }
  if (/pesticide|insecticide|dawa|aushadha|spray|fungicide/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Pesticides & Spray (Aushadha / Dawa)' };
  }
  if (/tractor|diesel|ploughing|rotavator|harvester|tiller|plow/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Tractor & Diesel' };
  }
  if (/coolie|kooli|labour|labor|workers|weeding|sowing|harvesting labour/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Farm Labor / Coolie (Kooli)' };
  }
  if (/borewell|motor|pump|drip|pipe|pipes|starter/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'Borewell & Irrigation' };
  }
  if (/farm|kheti|krishi|fencing|wire|sprayer|tools/.test(lower)) {
    return { category: 'Agriculture & Farming', subCategory: 'General Farm Expense' };
  }

  // 2. Health & Medical
  if (/doctor|hospital|clinic|appointment|consultation/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Doctor Consultation' };
  }
  if (/medicine|medicines|tablets?|pharmacy|medical store|syrup|injection|bandage/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Medicines & Pharmacy' };
  }
  if (/bp|sugar|blood test|scan|xray|lab test|operation/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Medical Tests & Scans' };
  }

  // 3. Family Needs & Kirana
  if (/ration|kirana|groceries|grocery|dal|oil|rice|atta|sugar|wheat flour/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'Ration & Kirana Groceries' };
  }
  if (/gas|cylinder|lpg/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'LPG Gas Cylinder' };
  }
  if (/electricity|current bill|eb bill|power bill/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'Electricity Bill' };
  }

  // 4. Trading & Investments
  if (/trading|invest|invested|stocks?|groww|zerodha|angel|upstox|crypto|shares/.test(lower)) {
    return { category: 'Trading & Investments', subCategory: 'Demat Investment' };
  }

  // 5. College & Student Life
  if (/fee|fees|college|exam|tuition|semester|admission|id card|fine|penalty/.test(lower)) {
    return { category: 'College Fees & Exams', subCategory: 'College Fees' };
  }
  if (/rent|room|hostel|pg|landlord|owner|flat|room rent/.test(lower)) {
    return { category: 'Room Rent & Stay', subCategory: 'Room Rent' };
  }
  if (/food|mess|lunch|dinner|breakfast|tea|chai|coffee|canteen|snack|samosa|maggi|biscuit|swiggy|zomato|hotel|restaurant|egg|milk|fruits|juice|water|dosa|biryani|roti/.test(lower)) {
    return { category: 'Food & Mess', subCategory: 'Food & Mess' };
  }
  if (/book|books|study|xerox|photocopy|print|notes|record|pen|stationery|pencil|calculator|lab|project|assignment|drawing|benchmark/.test(lower)) {
    return { category: 'College Work & Study', subCategory: 'Study & Xerox' };
  }
  if (/bus|auto|rickshaw|metro|train|petrol|fuel|bike|cab|uber|ola|rapido|ticket|pass/.test(lower)) {
    return { category: 'Travel & Transport', subCategory: 'Travel & Transport' };
  }
  if (/recharge|wifi|net|internet|haircut|clothes|shopping|movie|laundry|soap|shampoo|gym|watch|shoe/.test(lower)) {
    return { category: 'Personal & Utilities', subCategory: 'Personal & Lifestyle' };
  }

  // If sender is Father, default unclassified expense to Family Needs
  if (defaultMemberRole === 'Father') {
    return { category: 'Family Needs & Kirana', subCategory: 'Home Utilities & Maintenance' };
  }

  return { category: 'Other Expense', subCategory: 'General Expense' };
}

/**
 * Handle Udhar / Friend Split commands
 */
async function handleFriendDues(text) {
  const returnMatch = text.match(/(?:settled?|returned?)\s+([a-zA-Z]+)(?:\s+(\d+))?/i) ||
                      text.match(/([a-zA-Z]+)\s+returned(?:\s+(\d+))?/i);
  if (returnMatch) {
    const friend = returnMatch[1];
    const amount = returnMatch[2] ? parseFloat(returnMatch[2]) : null;

    const res = await db.settleFriendDuesByName(friend, amount);
    if (res.settledCount === 0) {
      return `ℹ️ No pending dues found for friend: *${friend}*`;
    }

    await db.addTransaction({
      type: 'INCOME',
      amount: res.totalSettled,
      category: 'Friend / Refund',
      sub_category: 'Friend Settled',
      description: `Settled due with ${friend}`,
      remarks: `Friend due cleared: ${friend}`,
      source: 'WhatsApp'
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
      sub_category: 'Lent to Friend',
      description: `Lent to ${friend}: ${reason}`,
      remarks: `Udhar given to ${friend}`,
      source: 'WhatsApp'
    });

    const friendSummary = await db.getFriendDuesSummary();
    const stats = await db.getStats();

    return `🤝 *Friend Udhar Tracked (You Lent Money)*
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
      sub_category: 'Borrowed from Friend',
      description: `Borrowed from ${friend}: ${reason}`,
      remarks: `Udhar taken from ${friend}`,
      source: 'WhatsApp'
    });

    const friendSummary = await db.getFriendDuesSummary();
    const stats = await db.getStats();

    return `🤝 *Friend Udhar Tracked (You Borrowed Money)*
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
 * Handle Internal Money Handover (Father gives money to family member to do works)
 */
async function handleFamilyHandover(text, senderName) {
  // Pattern: "father gave 5000 to shiva for farm work" or "daddy gave 3000 to shiva" or "handover: 5000 to shiva for fertilizer"
  const handoverMatch = text.match(/(?:handover|transfer):\s*(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i) ||
                        text.match(/(?:father|daddy|appaji|gave)\s+(?:gave\s+)?(?:rs\.?\s*)?(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);

  if (handoverMatch) {
    const amount = parseFloat(handoverMatch[1]);
    const recipient = handoverMatch[2];
    const purpose = handoverMatch[3] ? handoverMatch[3].trim() : 'Family & Farm Works';

    // 1. Add transfer record
    const transfer = await db.addFamilyTransfer({
      from_member: 'Father',
      to_member: recipient,
      amount,
      purpose
    });

    // 2. Add income transaction to recipient's tracking
    await db.addTransaction({
      type: 'INCOME',
      amount,
      category: 'Family Internal Transfer',
      sub_category: 'Handover from Father',
      description: `Funds from Father to ${recipient} for ${purpose}`,
      remarks: `Handover funds: ${purpose}`,
      member_name: recipient,
      given_by: 'Father',
      given_to: recipient,
      source: 'WhatsApp'
    });

    const familySummary = await db.getFamilySummary();

    return `👨‍👦 *Family Fund Handover Recorded!*
💰 *Amount Handed Over:* ${formatCurrency(amount)}
👨 *Given By:* Father
👤 *Handed To:* *${recipient}*
📝 *Purpose / Remarks:* ${purpose}

📊 *MEMBER CASH IN HAND STATUS:*
💵 *Total Cash with ${recipient}:* ${formatCurrency(transfer.remaining_balance)}
🌾 *Active Family Handovers:* ${familySummary.activeTransfers.length} pending tasks
💡 *To spend from this money:*
• For Farm/Family work, type: \`work: 1500 for diesel\`
• For personal need, type: \`personal: 100 tea\``;
  }

  return null;
}

/**
 * Main Message Handler with Full Member Awareness & Remarks Mapping
 */
async function handleMessage(rawText, source = 'WhatsApp', memberMeta = {}) {
  if (!isFinancialIntent(rawText)) {
    return null;
  }

  const text = rawText.trim();
  const lower = text.toLowerCase();

  const memberName = memberMeta.memberName || 'Shiva';
  const memberPhone = memberMeta.memberPhone || '';
  const memberRole = memberMeta.memberRole || (memberName.toLowerCase().includes('father') ? 'Father' : 'Student');
  const isFather = memberRole === 'Father' || memberName.toLowerCase().includes('father');

  // 1. "HI" / "HELLO" / "MENU" / "FORM" -> Show Tailored Interactive Entry Form & Records
  if (lower === 'hi' || lower === 'hello' || lower === 'hey' || lower === 'hii' || 
      lower === 'menu' || lower === 'form' || lower === 'start' || lower === 'help' || lower === '?') {
    
    const stats = await db.getStats();
    const fam = stats.familySummary;

    if (isFather) {
      return `👋 *Namaste Appaji / Father! Welcome to Family & Farm Tracker*
👤 *User:* ${memberName} (${memberRole})

📋 *COPY, FILL & SEND TO RECORD:*
────────────────────────
🌾 *Agriculture / Farm Expense:*
\`3000 urea fertilizer\`
\`1500 tractor diesel\`
\`800 coolie for weeding\`
\`2500 cotton seeds\`

💰 *Agriculture Income & Mandi:*
\`50000 sold cotton in mandi\`
\`15000 paddy crop sale\`
\`3500 dairy milk bill\`

🏥 *Health & Medical:*
\`1200 doctor fee and medicines\`
\`850 bp tablets from pharmacy\`

🏦 *Bank Deposits & Accounts:*
\`25000 deposited in bank account\`

👨‍👦 *Give Money to Family Member for Works:*
\`Gave 5000 to shiva for farm work\`
────────────────────────

📊 *FAMILY & FARM RECORDS SNAPSHOT:*
🌾 *Total Farm Expenses:* ${formatCurrency(fam.agriExpenseTotal)}
💰 *Total Farm Income:* ${formatCurrency(fam.agriIncomeTotal)}
🏥 *Health Expenses:* ${formatCurrency(fam.healthExpenseTotal)}
🏦 *Bank Deposits:* ${formatCurrency(fam.bankDepositTotal)}
💳 *Family Wallet Balance:* ${formatCurrency(stats.currentBalance)}

🔍 *Quick Commands:*
• Send \`agri\` - Farm seeds, fertilizer, tractor breakdown
• Send \`health\` - Medical bills & doctors
• Send \`handover\` - Money given to members & remaining cash
• Send \`family\` - All family members' spend`;
    }

    // Shiva / Student greeting
    return `👋 *Hello ${memberName}! Welcome to Your Daily Expense & Family Tracker*
👤 *User:* ${memberName} (${memberRole})

📋 *ENTRY FORM (Copy, fill & send to record):*
────────────────────────
💸 *Personal Student Expense:*
\`Expense: 50 chai\`
\`Expense: 120 canteen lunch\`
\`Expense: 450 engineering xerox\`

🌾 *Spend From Father's Handed-Over Money:*
\`Work: 1500 for tractor diesel\`
\`Work: 2000 for fertilizer\`
\`Personal: 100 tea from cash in hand\`

👨‍👦 *Received Money / Support:*
\`Income: 5000 from father\`
\`Income: 2000 from grandfather\`

🤝 *Friends Udhar:*
\`Lent: 200 to rahul\`
\`Borrow: 500 from amit\`
\`Settle: rahul 200\`

📈 *Trading Portfolio:*
\`Invest: 3000 in zerodha\`
\`Profit: 1200 in trading\`
────────────────────────

📊 *YOUR LIVE RECORDS RIGHT NOW:*
💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}
☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
🎯 *Safe Daily Spend:* ${formatCurrency(stats.safeDailySpend)}/day
🌾 *Farm Expenses Total:* ${formatCurrency(fam.agriExpenseTotal)}
👨‍👦 *Total Father Support:* ${formatCurrency(stats.totalFatherSupport)}

🔍 *Quick Record Commands:*
• Send \`today\` - Today's full spending list
• Send \`month\` - Month category breakdown
• Send \`bal\` - Live balance check
• Send \`agri\` - Farm & crop expenses
• Send \`handover\` - Cash handed over by Father & balance in hand
• Send \`udhar\` - Who owes you money
• Send \`dad report\` - Clean summary for parents`;
  }

  // 2. AGRICULTURE / FARM SUMMARY
  if (lower === 'agri' || lower === 'farm' || lower === 'kheti' || lower === 'crops') {
    const stats = await db.getStats();
    const fam = stats.familySummary;

    let expenseLines = fam.agriExpenseSubcategories.length > 0
      ? fam.agriExpenseSubcategories.map(s => `• ${s.sub_category || 'General'}: ${formatCurrency(s.total)}`).join('\n')
      : '• No farm expenses logged yet';

    let incomeLines = fam.agriIncomeSubcategories.length > 0
      ? fam.agriIncomeSubcategories.map(s => `• ${s.sub_category || 'General'}: ${formatCurrency(s.total)}`).join('\n')
      : '• No crop sales logged yet';

    return `🌾 *AGRICULTURE & FARMING FINANCIAL REPORT*

💸 *Farm Expenses (${formatCurrency(fam.agriExpenseTotal)}):*
${expenseLines}

💰 *Crop Sales & Mandi Income (${formatCurrency(fam.agriIncomeTotal)}):*
${incomeLines}

⚖️ *Net Farm Profit / Balance:* ${formatCurrency(fam.agriIncomeTotal - fam.agriExpenseTotal)}`;
  }

  // 3. HEALTH & MEDICAL SUMMARY
  if (lower === 'health' || lower === 'medical' || lower === 'hospital' || lower === 'doctor') {
    const stats = await db.getStats();
    const fam = stats.familySummary;

    let lines = fam.healthExpenseSubcategories.length > 0
      ? fam.healthExpenseSubcategories.map(s => `• ${s.sub_category || 'Doctor / Meds'}: ${formatCurrency(s.total)}`).join('\n')
      : '• No medical expenses recorded yet';

    return `🏥 *FAMILY HEALTH & MEDICAL EXPENSE REPORT*
💸 *Total Medical Spending:* ${formatCurrency(fam.healthExpenseTotal)}

📋 *Breakdown:*
${lines}
💳 *Current Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 4. HANDOVER / WORK STATUS
  if (lower === 'handover' || lower === 'handovers' || lower === 'transfer' || lower === 'transfers' || lower === 'work status') {
    const fam = (await db.getStats()).familySummary;
    const active = fam.activeTransfers;

    if (active.length === 0) {
      return `👨‍👦 *Family Fund Handovers:*
ℹ️ No active fund handovers currently pending.
All funds handed over by Father have been accounted for!`;
    }

    const list = active.slice(0, 5).map(t => 
      `• *${t.from_member} ➔ ${t.to_member}*: ${formatCurrency(t.amount)}
  📝 Purpose: ${t.purpose || 'Works'}
  🌾 Spent on Works: ${formatCurrency(t.spent_on_family)}
  ☕ Personal: ${formatCurrency(t.spent_on_personal)}
  💵 *Left in Hand: ${formatCurrency(t.remaining_balance)}*`
    ).join('\n\n');

    return `👨‍👦 *FAMILY FUND HANDOVERS & CASH IN HAND:*
${list}

📊 *Total Cash in Hand with Members:* ${formatCurrency(fam.transfersSummary.totalHandoverRemaining)}`;
  }

  // 5. FAMILY MEMBERS SUMMARY
  if (lower === 'family' || lower === 'members') {
    const stats = await db.getStats();
    const members = await db.getFamilyMembers();
    const breakdown = stats.familySummary.memberBreakdown;

    const list = members.map(m => {
      const b = breakdown.find(x => x.member_name.toLowerCase().includes(m.name.toLowerCase())) || {};
      return `👤 *${m.name}* (${m.role}):
   Spent: ${formatCurrency(b.total_expense || 0)} | Received: ${formatCurrency(b.total_income || 0)}`;
    }).join('\n\n');

    return `👨‍👩‍👦 *FAMILY MEMBERS SUMMARY:*
${list}

💳 *Total Family Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 6. ALL RECORDS command
  if (lower === 'records' || lower === 'record' || lower === 'all records') {
    const stats = await db.getStats();
    const fam = stats.familySummary;
    const trading = stats.tradingStats;
    const friends = stats.friendDuesSummary;

    return `📊 *ALL FINANCIAL RECORDS AT A GLANCE:*

💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}
📈 *Total Income:* ${formatCurrency(stats.totalIncome)}
📉 *Total Expenses:* ${formatCurrency(stats.totalExpense)}

🌾 *Agriculture & Farming:*
• Expenses: ${formatCurrency(fam.agriExpenseTotal)}
• Mandi & Crops: ${formatCurrency(fam.agriIncomeTotal)}

🏥 *Family Health:* ${formatCurrency(fam.healthExpenseTotal)}
🏦 *Bank Deposits:* ${formatCurrency(fam.bankDepositTotal)}
👨‍👦 *Father Support:* ${formatCurrency(stats.totalFatherSupport)}
👴 *Grandfather Support:* ${formatCurrency(stats.totalGrandfatherSupport)}

📈 *Trading Portfolio:*
• Capital: ${formatCurrency(trading.netTradingCapital)} (Invested: ${formatCurrency(trading.totalInvested)}, Profit: ${formatCurrency(trading.totalProfits)})

🤝 *Friends Udhar:*
• To Receive: ${formatCurrency(friends.totalLentPending)}
• You Owe: ${formatCurrency(friends.totalBorrowedPending)}
• Net Pending: ${formatCurrency(friends.netFriendBalance)}`;
  }

  // 7. BALANCE command
  if (lower === 'bal' || lower === 'balance' || lower === 'wallet' || lower === 'status') {
    const stats = await db.getStats();
    return `💳 *Live Wallet Balance:* ${formatCurrency(stats.currentBalance)}
📈 Total Income: ${formatCurrency(stats.totalIncome)}
📉 Total Expenses: ${formatCurrency(stats.totalExpense)}
☕ Spent Today: ${formatCurrency(stats.spentToday)}
📉 Spent This Month: ${formatCurrency(stats.spentThisMonth)}
💡 Safe Daily Spend: ${formatCurrency(stats.safeDailySpend)}/day`;
  }

  // 8. TODAY command
  if (lower === 'today') {
    const transactions = await db.getTransactions({ limit: 15 });
    const todayStr = new Date().toISOString().split('T')[0];
    const todayList = transactions.filter(t => t.created_at.startsWith(todayStr));

    if (todayList.length === 0) {
      return `📅 *Today's Transactions:*\n\nNo transactions recorded today yet. Type e.g. \`50 chai\` or \`3000 fertilizer\` to log an entry!`;
    }

    let totalSpent = 0;
    const list = todayList.map(t => {
      if (t.type === 'EXPENSE') totalSpent += Number(t.amount);
      const icon = t.type === 'INCOME' ? '🟢 +' : '🔴 -';
      return `${icon}${formatCurrency(t.amount)}: *${t.sub_category || t.category}* (${t.remarks || t.description}) [${t.member_name}]`;
    }).join('\n');

    return `📅 *Today's Transactions:*\n\n${list}\n\n💸 *Total Spent Today:* ${formatCurrency(totalSpent)}`;
  }

  // 9. DAD / FAMILY REPORT
  if (lower === 'dad report' || lower === 'father report' || lower === 'family report') {
    const report = await db.getDadReport();
    let breakdownStr = '';
    if (report.categories && report.categories.length > 0) {
      breakdownStr = report.categories.map(c => `• ${c.category}: ${formatCurrency(c.total)} (${c.count} items)`).join('\n');
    }

    return `📋 *FAMILY ACCOUNTABILITY REPORT (${report.monthName})*
👨 *User:* ${memberName}

👨‍👦 *Total Received from Father:* ${formatCurrency(report.fatherThisMonth)}
👴 *Received from Grandfather:* ${formatCurrency(report.grandFatherThisMonth)}
💸 *Total Spent This Month:* ${formatCurrency(report.spentThisMonth)}
💳 *Current Balance Remaining:* ${formatCurrency(report.currentBalance)}

📂 *Where Money Was Spent:*
${breakdownStr}`;
  }

  // 10. UNDO command
  if (lower === 'undo' || lower === 'cancel') {
    const undone = await db.undoLastTransaction();
    if (!undone) {
      return `⚠️ No recent transaction found to undo.`;
    }
    const stats = await db.getStats();
    return `🗑️ *Last Transaction Reverted!*
Reverted: ${undone.type === 'INCOME' ? '+' : '-'}${formatCurrency(undone.amount)} (${undone.sub_category || undone.category})
💰 *Updated Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 11. Check for Family Handover first (e.g. "Father gave 5000 to shiva")
  const handoverResult = await handleFamilyHandover(text, memberName);
  if (handoverResult) {
    return handoverResult;
  }

  // 12. Check for Friend Udhar Actions (Lent / Borrowed / Settled)
  const friendResult = await handleFriendDues(text);
  if (friendResult) {
    return friendResult;
  }

  // 13. SPENDING FROM HANDED-OVER MONEY ("work: 1500 for diesel" or "personal: 100 tea")
  let isFamilyWorkSpend = 0;
  let forceType = null;
  let cleanInput = text;

  if (/^work:\s*/i.test(cleanInput)) {
    isFamilyWorkSpend = 1;
    forceType = 'EXPENSE';
    cleanInput = cleanInput.replace(/^work:\s*/i, '');
  } else if (/^personal:\s*/i.test(cleanInput)) {
    isFamilyWorkSpend = 0;
    forceType = 'EXPENSE';
    cleanInput = cleanInput.replace(/^personal:\s*/i, '');
  } else if (/^expense:\s*/i.test(cleanInput)) {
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

  // 14. DETECT TRANSACTION TYPE
  const isGrandfather = /grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/i.test(cleanInput);
  const isCropIncome = /sold cotton|cotton sale|paddy sale|crop sale|harvest income|dairy|milk bill|pm kisan/i.test(cleanInput);
  const isBankDeposit = /deposit|deposited|bank deposit|canara|gramin|manipur|manappuram|sbi/i.test(cleanInput) && !/fee|exam|from bank/i.test(cleanInput);
  const isFatherIncome = /father|dad|papa|appaji|daddy/i.test(cleanInput) && !/gave to|spent|paid/i.test(cleanInput);
  const isTradingGain = /trading\s+profit|trading\s+gain|stock\s+profit|\+.*trading/i.test(cleanInput);

  const isIncome = forceType === 'INCOME' || (
    forceType === null && (
      cleanInput.startsWith('+') ||
      /\b(received|got|credited|income|stipend|salary|scholarship|profit)\b/i.test(cleanInput) ||
      isCropIncome ||
      isBankDeposit ||
      isFatherIncome ||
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

  // Extract remarks / raw description
  let remarks = cleanInput
    .replace(matchedStr, '')
    .replace(/^[+-/#]/, '')
    .replace(/\b(spent|paid|received|got|for|on|rs|inr|deposited|deposit|sold)\b/gi, '')
    .trim();

  // Detect category and subcategory
  const { category, subCategory } = detectCategoryAndSub(cleanInput, type, memberRole);
  if (!remarks) {
    remarks = subCategory || category;
  }

  // Attribution: who spent/received
  const activeMemberName = memberName || 'Shiva';
  const givenBy = isFatherIncome ? 'Father' : (isGrandfather ? 'Grandfather' : '');
  const givenTo = isFatherIncome ? activeMemberName : '';

  // Save to database
  const created = await db.addTransaction({
    type,
    amount,
    category,
    sub_category: subCategory,
    description: remarks,
    remarks,
    member_name: activeMemberName,
    member_phone: memberPhone,
    given_by: givenBy,
    given_to: givenTo,
    is_family_work: isFamilyWorkSpend,
    payment_method: isBankDeposit ? 'Bank Deposit' : 'UPI / Cash',
    source,
    raw_message: text
  });

  const stats = await db.getStats();
  const fam = stats.familySummary;

  // 15. CONFIRMATION RESPONSES WITH LIVE RECORDS SNAPSHOT
  if (type === 'INCOME') {
    let incomeHeader = '🎉 *Income / Receipt Recorded!*';
    if (category.includes('Agriculture')) incomeHeader = '🌾 *Crop Sale / Farm Income Recorded!*';
    if (category.includes('Bank Deposit')) incomeHeader = '🏦 *Bank Deposit Recorded!*';
    if (category.includes('Father')) incomeHeader = '👨‍👦 *Father Support Recorded!*';

    return `${incomeHeader}
💵 *Amount:* +${formatCurrency(amount)}
📁 *Category:* ${category}
🏷️ *Sub-Category:* ${subCategory}
📝 *Remarks:* ${remarks}
👤 *Member:* ${activeMemberName}

📊 *YOUR UPDATED RECORDS:*
${fam.agriIncomeTotal > 0 ? `🌾 *Total Farm Income:* ${formatCurrency(fam.agriIncomeTotal)}\n` : ''}${fam.bankDepositTotal > 0 ? `🏦 *Total Bank Deposits:* ${formatCurrency(fam.bankDepositTotal)}\n` : ''}👨‍👦 *Total Father Support:* ${formatCurrency(stats.totalFatherSupport)}
💳 *New Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
  } else {
    let expenseHeader = '✅ *Expense Recorded!*';
    if (category.includes('Agriculture')) expenseHeader = '🌾 *Agriculture / Farm Expense Recorded!*';
    if (category.includes('Health')) expenseHeader = '🏥 *Health & Medical Expense Recorded!*';
    if (isFamilyWorkSpend === 1) expenseHeader = '🚜 *Farm / Family Work Expense Recorded!*';

    return `${expenseHeader}
💸 *Amount:* -${formatCurrency(amount)}
📁 *Category:* ${category}
🏷️ *Sub-Category:* ${subCategory}
📝 *Remarks:* ${remarks}
👤 *Member:* ${activeMemberName}
${isFamilyWorkSpend === 1 ? '💡 *Deducted from Father\'s Handed-Over Funds*\n' : ''}
📊 *YOUR UPDATED RECORDS:*
${category.includes('Agriculture') ? `🌾 *Total Farm Expenses:* ${formatCurrency(fam.agriExpenseTotal)}\n` : ''}${category.includes('Health') ? `🏥 *Total Medical Expenses:* ${formatCurrency(fam.healthExpenseTotal)}\n` : ''}☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
📉 *Spent This Month:* ${formatCurrency(stats.spentThisMonth)}
💡 *Safe Daily Spend Left:* ${formatCurrency(stats.safeDailySpend)}/day
💳 *Remaining Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
  }
}

module.exports = {
  formatCurrency,
  extractAmount,
  detectCategoryAndSub,
  isFinancialIntent,
  handleMessage
};
