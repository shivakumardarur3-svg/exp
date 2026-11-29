// parser.js - Intelligent Financial NLP Parser for Joint Family & Individual Students
// Handles Dad, Uncle, Shiva, Brother, Sister & Mother accounts separately with shared agriculture pool
const config = require('./config');
const db = require('./db');

function formatCurrency(amount) {
  return `${config.CURRENCY_SYMBOL}${Number(amount || 0).toLocaleString('en-IN')}`;
}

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
  if (text.length > 240) {
    return false;
  }

  if (text.split('\n').length > 5) {
    return false;
  }

  const lower = text.toLowerCase().trim();

  // 3. ALLOW recognized commands & greetings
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
    'students', 'student', 'education', 'family', 'members'
  ];

  if (commands.includes(lower)) {
    return true;
  }

  // 4. Allow structured form prefixes
  if (/^(expense|income|invest|profit|lent|borrow|due|work|family|personal|handover|transfer|edu):\s*/i.test(text)) {
    return true;
  }

  // 5. Must have an amount or settle
  const hasAmount = /(?:(?:rs\.?|inr|₹)\s*)?\d+(?:\.\d+)?(?:\s*k\b)?/i.test(text);
  if (!hasAmount && !lower.startsWith('settle')) {
    return false;
  }

  if (text.startsWith('+') || text.startsWith('-') || text.startsWith('#') || text.startsWith('/')) {
    return true;
  }

  const financialKeywords = [
    // General & Family
    'spent', 'paid', 'spend', 'buy', 'bought', 'cost', 'credited', 'received', 'got', 'stipend', 'scholarship',
    'father', 'dad', 'papa', 'appaji', 'uncle', 'chacha', 'chikkappa', 'doddappa', 'mom', 'mother', 'brother', 'sister', 'parents', 'grandfather', 'grandpa',
    // Student Education & College/School
    'fee', 'fees', 'college', 'school', 'exam', 'semester', 'admission', 'tuition', 'coaching', 'uniform',
    'book', 'books', 'xerox', 'photocopy', 'print', 'notes', 'record', 'pen', 'stationery', 'notebook', 'practical',
    'mess', 'canteen', 'tea', 'chai', 'coffee', 'lunch', 'dinner', 'breakfast', 'snacks', 'samosa', 'maggi', 'dosa',
    'rent', 'room', 'hostel', 'pg', 'bus', 'auto', 'metro', 'train', 'petrol', 'fuel', 'pass', 'recharge',
    // Agriculture Expenses
    'seeds', 'seed', 'beej', 'bittana', 'fertilizer', 'fertilizers', 'khata', 'urea', 'dap', 'potash', 'khad', 'gobar',
    'pesticide', 'insecticide', 'dawa', 'aushadha', 'spray', 'fungicide',
    'tractor', 'diesel', 'ploughing', 'rotavator', 'harvester', 'tiller', 'plow',
    'coolie', 'kooli', 'labour', 'labor', 'workers', 'weeding', 'harvesting',
    'borewell', 'motor', 'pump', 'drip', 'pipe',
    // Agriculture Income / Crops
    'cotton', 'hatti', 'kapas', 'paddy', 'bhatta', 'rice', 'jowar', 'jola', 'maize', 'sugarcane', 'wheat',
    'mandi', 'market yard', 'apmc', 'harvest', 'crop sale', 'vegetables', 'mirchi', 'milk', 'dairy', 'pm kisan',
    // Banking & Handovers
    'deposit', 'deposited', 'bank', 'canara', 'gramin', 'manipur', 'manappuram', 'sbi', 'account', 'transfer', 'transferred', 'gave to', 'given to', 'handover',
    // Health & Medical
    'doctor', 'hospital', 'clinic', 'medicine', 'medicines', 'tablets', 'pharmacy', 'medical', 'injection', 'bp', 'sugar',
    // Family Needs
    'ration', 'kirana', 'groceries', 'gas cylinder', 'lpg', 'electricity', 'current bill',
    // Trading & Udhar
    'trading', 'trade', 'groww', 'zerodha', 'angel', 'upstox', 'stocks', 'invest', 'invested', 'profit',
    'lent', 'gave', 'borrow', 'borrowed', 'took', 'return', 'returned', 'settle', 'settled', 'udhar', 'due', 'dues'
  ];

  return financialKeywords.some(kw => lower.includes(kw));
}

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
 * Detect Category and Sub-Category with precision for Joint Family & Students
 */
function detectCategoryAndSub(text, type, memberRole = '') {
  const lower = text.toLowerCase();
  const isStudent = memberRole.toLowerCase().includes('student');

  // -------------------------------------------------------------
  // INCOME CLASSIFICATION (Shared Joint Family Pool)
  // -------------------------------------------------------------
  if (type === 'INCOME') {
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
    if (/deposit|deposited|bank|canara|gramin|manipur|manappuram|sbi|fd|savings/.test(lower)) {
      return { category: 'Bank Deposit / Savings', subCategory: 'Bank Deposit Account' };
    }
    if (/father gave|daddy gave|appaji gave|uncle gave|handover|received from father|received from uncle/.test(lower)) {
      return { category: 'Father / Family Allocation', subCategory: 'Family Fund Allocation' };
    }
    if (/grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/.test(lower)) {
      return { category: 'Grandfather Support / Family Gift', subCategory: 'Family Gift' };
    }
    if (/trading|trade|stock|groww|zerodha|profit|gain/.test(lower)) {
      return { category: 'Trading Profits / Gains', subCategory: 'Trading Profit' };
    }
    if (/scholarship|stipend|internship/.test(lower)) {
      return { category: 'Scholarship / Stipend', subCategory: 'Academic Stipend' };
    }
    if (/friend|borrow|return|returned|refund|lent/.test(lower)) {
      return { category: 'Friend / Refund', subCategory: 'Friend Refund' };
    }

    return { category: 'Other Income', subCategory: 'General Income' };
  }

  // -------------------------------------------------------------
  // EXPENSE CLASSIFICATION (Separate Students vs Shared Farm/Family)
  // -------------------------------------------------------------

  // 1. Student Education Fees
  if (/fee|fees|tuition|exam|semester|admission|registration|coaching|uniform/.test(lower)) {
    return { category: 'Student Education & Fees', subCategory: 'College / School Tuition Fees' };
  }

  // 2. Student Books & Study Material
  if (/book|books|xerox|photocopy|print|notes|record|pen|stationery|pencil|practical|lab record|drawing/.test(lower)) {
    return { category: 'Student Books & Study Material', subCategory: 'Textbooks & Reference Books' };
  }

  // 3. Student Mess & Food
  if (/mess|canteen|tea|chai|coffee|snacks|lunch|dinner|breakfast|samosa|maggi|biscuit|swiggy|zomato|dosa|biryani|hotel|restaurant/.test(lower)) {
    return { category: 'Student Food & Mess', subCategory: 'Canteen Lunch & Snacks' };
  }

  // 4. Student Room & Stay
  if (/room|hostel|pg|landlord|room rent|stay/.test(lower)) {
    return { category: 'Student Room & Stay', subCategory: 'Room Rent' };
  }

  // 5. Agriculture & Farming (Shared Joint Family Pool)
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

  // 6. Health & Medical
  if (/doctor|hospital|clinic|appointment|consultation/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Doctor Consultation' };
  }
  if (/medicine|medicines|tablets?|pharmacy|medical store|syrup|injection|bandage/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Medicines & Pharmacy' };
  }
  if (/bp|sugar|blood test|scan|xray|lab test|operation/.test(lower)) {
    return { category: 'Health & Medical', subCategory: 'Medical Tests & Scans' };
  }

  // 7. Family Needs & Kirana
  if (/ration|kirana|groceries|grocery|dal|oil|rice|atta|sugar|wheat flour/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'Ration & Kirana Groceries' };
  }
  if (/gas|cylinder|lpg/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'LPG Gas Cylinder' };
  }
  if (/electricity|current bill|eb bill|power bill/.test(lower)) {
    return { category: 'Family Needs & Kirana', subCategory: 'Electricity Bill' };
  }

  // 8. Trading & Demat
  if (/trading|invest|invested|stocks?|groww|zerodha|angel|upstox|crypto|shares/.test(lower)) {
    return { category: 'Trading & Investments', subCategory: 'Demat Investment' };
  }

  // 9. Travel & Transport
  if (/bus|auto|rickshaw|metro|train|petrol|fuel|bike|cab|uber|ola|rapido|ticket|pass/.test(lower)) {
    return { category: 'Travel & Transport', subCategory: 'Travel & Transport' };
  }

  // 10. Personal & Lifestyle
  if (/recharge|wifi|net|internet|haircut|clothes|shopping|movie|laundry|soap|shampoo|gym|shoe/.test(lower)) {
    return { category: 'Personal & Utilities', subCategory: 'Personal & Utilities' };
  }

  if (isStudent) {
    return { category: 'Student Books & Study Material', subCategory: 'Study & Xerox' };
  }

  return { category: 'Other Expense', subCategory: 'General Expense' };
}

/**
 * Handle Udhar / Friend Split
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
🟢 Total to Receive: ${formatCurrency(friendSummary.totalLentPending)}
🔴 Total You Owe: ${formatCurrency(friendSummary.totalBorrowedPending)}
💳 *Wallet Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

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
    return `🤝 *Friend Udhar Tracked (Lent)*
👤 Friend: *${friend}*
💸 Amount: -${formatCurrency(amount)}
🟢 *${friend} owes you:* ${formatCurrency(amount)}`;
  }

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
    return `🤝 *Friend Udhar Tracked (Borrowed)*
👤 Friend: *${friend}*
💵 Amount: +${formatCurrency(amount)}
🔴 *You owe ${friend}:* ${formatCurrency(amount)}`;
  }

  return null;
}

/**
 * Handle Allocations from Dad or Uncle to Children / Members
 */
async function handleFamilyHandover(text, senderName) {
  // Pattern: "father gave 3000 to brother for college" or "uncle gave 2000 to sister" or "dad gave 5000 to shiva"
  const handoverMatch = text.match(/(?:handover|transfer):\s*(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i) ||
                        text.match(/(?:father|dad|papa|appaji|uncle|chacha|gave)\s+(?:gave\s+)?(?:rs\.?\s*)?(\d+)\s+(?:to\s+)?([a-zA-Z]+)(?:\s+(?:for\s+)?(.+))?/i);

  if (handoverMatch) {
    const amount = parseFloat(handoverMatch[1]);
    let recipient = handoverMatch[2].trim();
    const purpose = handoverMatch[3] ? handoverMatch[3].trim() : 'Education & Family Works';

    // Normalize recipient name
    if (/shiva/i.test(recipient)) recipient = 'Shiva';
    else if (/brother/i.test(recipient)) recipient = 'Brother';
    else if (/sister/i.test(recipient)) recipient = 'Sister';
    else if (/mother|mom/i.test(recipient)) recipient = 'Mother';

    const giver = /uncle|chacha/i.test(text) ? "Dad's Brother / Uncle" : 'Father / Dad';

    // 1. Record transfer
    const transfer = await db.addFamilyTransfer({
      from_member: giver,
      to_member: recipient,
      amount,
      purpose
    });

    // 2. Add income transaction credited to recipient's student account
    await db.addTransaction({
      type: 'INCOME',
      amount,
      category: 'Father / Family Allocation',
      sub_category: `Allocation from ${giver}`,
      description: `Funds from ${giver} to ${recipient} for ${purpose}`,
      remarks: `Handover funds: ${purpose}`,
      member_name: recipient,
      given_by: giver,
      given_to: recipient,
      source: 'WhatsApp'
    });

    return `👨‍👦 *Family Fund Allocation Recorded!*
💰 *Amount Given:* ${formatCurrency(amount)}
👨 *Given By:* ${giver}
👤 *Handed To:* *${recipient}*
📝 *Purpose:* ${purpose}

📊 *${recipient.toUpperCase()}'S ACCOUNT:*
💵 *Total Cash in Hand with ${recipient}:* ${formatCurrency(transfer.remaining_balance)}
💡 *To spend from this money:*
• For college/school: type directly e.g. \`500 books\` or \`1200 exam fee\`
• For family/farm work: type \`work: 1000 for fertilizer\``;
  }

  return null;
}

/**
 * Main Message Handler with Full Member Awareness & Separate Student Tracking
 */
async function handleMessage(rawText, source = 'WhatsApp', memberMeta = {}) {
  if (!isFinancialIntent(rawText)) {
    return null;
  }

  const text = rawText.trim();
  const lower = text.toLowerCase();

  const memberName = memberMeta.memberName || 'Shiva';
  const memberPhone = memberMeta.memberPhone || '';
  const memberRole = memberMeta.memberRole || (memberName.toLowerCase().includes('father') ? 'Father / Head of Family' : 'Student');
  
  const isHead = /father|dad|uncle|head/i.test(memberRole) || /father|dad|uncle/i.test(memberName);
  const isStudent = /student/i.test(memberRole) || /shiva|brother|sister/i.test(memberName);

  // 1. GREETING ("HI" / "HELLO" / "MENU" / "START")
  if (lower === 'hi' || lower === 'hello' || lower === 'hey' || lower === 'hii' || 
      lower === 'menu' || lower === 'form' || lower === 'start' || lower === 'help' || lower === '?') {
    
    const stats = await db.getStats();
    const fam = stats.familySummary;

    // A. For Father or Uncle (Joint Family Agriculture & Allocations)
    if (isHead) {
      return `👋 *Namaste ${memberName}! Welcome to Joint Family & Farm Tracker*
👤 *User:* ${memberName} (${memberRole})

📋 *COPY, FILL & SEND TO RECORD:*
────────────────────────
🌾 *Agriculture / Farm Expense:*
\`3000 urea fertilizer\`
\`1500 tractor diesel\`
\`800 coolie for weeding\`
\`2500 cotton seeds\`

💰 *Crop Sales & Mandi Income:*
\`50000 sold cotton in mandi\`
\`15000 paddy crop sale\`
\`3500 dairy milk bill\`

👨‍👦 *Give Money to Children / Students:*
\`Gave 3000 to brother for college fees\`
\`Gave 2000 to sister for books\`
\`Gave 5000 to shiva for mess & farm work\`

🏥 *Health & Family:*
\`1200 doctor fee and medicines\`
\`25000 deposited in bank account\`
────────────────────────

📊 *JOINT FAMILY OVERVIEW:*
🌾 *Total Farm Expenses:* ${formatCurrency(fam.agriExpenseTotal)}
💰 *Total Farm Income:* ${formatCurrency(fam.agriIncomeTotal)}
🏦 *Bank Deposits:* ${formatCurrency(fam.bankDepositTotal)}
💳 *Joint Family Balance:* ${formatCurrency(stats.currentBalance)}

🔍 *Commands:* Send \`agri\` (farm report), \`students\` (children's spending), \`handover\` (cash with children).`;
    }

    // B. For Students (Shiva, Brother, Sister) - Maintained Completely Separately!
    const studentData = fam.studentsSummary?.find(s => s.name.toLowerCase().includes(memberName.toLowerCase())) || {};

    return `👋 *Hello ${memberName}! Welcome to Your Student Expense Tracker*
👤 *User:* ${memberName} (${memberRole})

📋 *STUDENT ENTRY FORM (Copy, fill & send):*
────────────────────────
📚 *Education & College/School:*
\`500 college textbooks\`
\`250 xerox and practical notes\`
\`1200 semester exam fee\`
\`350 stationery and pens\`

☕ *Mess, Food & Living:*
\`50 chai\`
\`120 canteen lunch\`
\`4500 room / hostel rent\`

🚜 *Spend From Family Money for Farm Works:*
\`work: 1500 for tractor diesel\`
\`work: 2000 for fertilizer\`
\`personal: 100 tea\`
────────────────────────

📊 *YOUR SEPARATE STUDENT ACCOUNT (${memberName.toUpperCase()}):*
💵 *Cash in Hand Remaining:* ${formatCurrency(studentData.cashInHand || 0)}
📚 *Education Spent:* ${formatCurrency(studentData.educationSpent || 0)}
☕ *Living & Mess Spent:* ${formatCurrency(studentData.livingSpent || 0)}
📉 *Total You Spent:* ${formatCurrency(studentData.totalSpent || 0)}
💳 *Your Account Balance:* ${formatCurrency(studentData.balance || 0)}

🔍 *Commands:* Send \`today\` (today's list), \`month\` (month spend), \`records\` (full records).`;
  }

  // 2. STUDENTS EXPANSION SUMMARY
  if (lower === 'students' || lower === 'student' || lower === 'education') {
    const fam = (await db.getStats()).familySummary;
    const list = (fam.studentsSummary || []).map(s => 
      `🎓 *${s.name}* (Student):
   📚 Education: ${formatCurrency(s.educationSpent)}
   ☕ Living & Mess: ${formatCurrency(s.livingSpent)}
   📉 Total Spent: ${formatCurrency(s.totalSpent)}
   💵 Cash in Hand Left: *${formatCurrency(s.cashInHand)}*`
    ).join('\n\n');

    return `📚 *SEPARATE STUDENTS EXPENSE SUMMARY:*
${list}

👨‍👦 *Total Cash in Hand with Students:* ${formatCurrency(fam.transfersSummary.totalHandoverRemaining)}`;
  }

  // 3. AGRICULTURE SUMMARY
  if (lower === 'agri' || lower === 'farm' || lower === 'kheti' || lower === 'crops') {
    const fam = (await db.getStats()).familySummary;

    let expenseLines = fam.agriExpenseSubcategories.length > 0
      ? fam.agriExpenseSubcategories.map(s => `• ${s.sub_category || 'General'}: ${formatCurrency(s.total)}`).join('\n')
      : '• No farm expenses logged yet';

    let incomeLines = fam.agriIncomeSubcategories.length > 0
      ? fam.agriIncomeSubcategories.map(s => `• ${s.sub_category || 'General'}: ${formatCurrency(s.total)}`).join('\n')
      : '• No crop sales logged yet';

    return `🌾 *JOINT FAMILY AGRICULTURE & FARM REPORT*

💸 *Farm Expenses (${formatCurrency(fam.agriExpenseTotal)}):*
${expenseLines}

💰 *Crop & Mandi Receipts (${formatCurrency(fam.agriIncomeTotal)}):*
${incomeLines}

⚖️ *Net Farm Profit:* ${formatCurrency(fam.agriIncomeTotal - fam.agriExpenseTotal)}`;
  }

  // 4. HANDOVER / TRANSFERS SUMMARY
  if (lower === 'handover' || lower === 'handovers' || lower === 'transfer' || lower === 'transfers' || lower === 'work status') {
    const fam = (await db.getStats()).familySummary;
    const active = fam.activeTransfers;

    if (active.length === 0) {
      return `👨‍👦 *Family Fund Allocations:*
ℹ️ No active fund handovers pending. All funds given to children have been accounted for!`;
    }

    const list = active.slice(0, 6).map(t => 
      `• *${t.from_member} ➔ ${t.to_member}*: ${formatCurrency(t.amount)}
  📝 Purpose: ${t.purpose || 'Works'}
  🌾 Spent Works: ${formatCurrency(t.spent_on_family)} | ☕ Personal: ${formatCurrency(t.spent_on_personal)}
  💵 *Left in Hand: ${formatCurrency(t.remaining_balance)}*`
    ).join('\n\n');

    return `👨‍👦 *FAMILY MONEY HANDOVERS & CASH IN HAND:*
${list}

📊 *Total Cash in Hand Across Members:* ${formatCurrency(fam.transfersSummary.totalHandoverRemaining)}`;
  }

  // 5. ALL RECORDS
  if (lower === 'records' || lower === 'record' || lower === 'all records') {
    const stats = await db.getStats();
    const fam = stats.familySummary;

    return `📊 *JOINT FAMILY FINANCIAL RECORDS:*

💳 *Shared Family Balance:* ${formatCurrency(stats.currentBalance)}
🌾 *Farm Expenses:* ${formatCurrency(fam.agriExpenseTotal)}
💰 *Crop & Mandi Income:* ${formatCurrency(fam.agriIncomeTotal)}
🏥 *Health Expenses:* ${formatCurrency(fam.healthExpenseTotal)}
🏦 *Bank Deposits:* ${formatCurrency(fam.bankDepositTotal)}

🎓 *Separate Student Expansions:*
${fam.studentsSummary?.map(s => `• *${s.name}*: Spent ${formatCurrency(s.totalSpent)} (Cash in Hand: ${formatCurrency(s.cashInHand)})`).join('\n')}

🤝 *Friends Udhar Net:* ${formatCurrency(stats.friendDuesSummary.netFriendBalance)}`;
  }

  // 6. BALANCE
  if (lower === 'bal' || lower === 'balance' || lower === 'wallet' || lower === 'status') {
    const stats = await db.getStats();
    const fam = stats.familySummary;
    const studentData = fam.studentsSummary?.find(s => s.name.toLowerCase().includes(memberName.toLowerCase())) || {};

    if (isStudent) {
      return `💳 *Student Balance (${memberName}):* ${formatCurrency(studentData.balance || 0)}
💵 *Cash in Hand with You:* ${formatCurrency(studentData.cashInHand || 0)}
📚 Education Spent: ${formatCurrency(studentData.educationSpent || 0)}
☕ Living Spent: ${formatCurrency(studentData.livingSpent || 0)}
📉 Total You Spent: ${formatCurrency(studentData.totalSpent || 0)}`;
    }

    return `💳 *Joint Family Balance:* ${formatCurrency(stats.currentBalance)}
📈 Total Income: ${formatCurrency(stats.totalIncome)}
📉 Total Expenses: ${formatCurrency(stats.totalExpense)}
🌾 Farm Outflow: ${formatCurrency(fam.agriExpenseTotal)}
💰 Farm Inflow: ${formatCurrency(fam.agriIncomeTotal)}`;
  }

  // 7. TODAY
  if (lower === 'today') {
    const transactions = await db.getTransactions({ limit: 20 });
    const todayStr = new Date().toISOString().split('T')[0];
    const todayList = transactions.filter(t => t.created_at.startsWith(todayStr));

    if (todayList.length === 0) {
      return `📅 *Today's Transactions:*\n\nNo transactions recorded today yet. Type e.g. \`500 books\` or \`3000 fertilizer\` to log an entry!`;
    }

    let totalSpent = 0;
    const list = todayList.map(t => {
      if (t.type === 'EXPENSE') totalSpent += Number(t.amount);
      const icon = t.type === 'INCOME' ? '🟢 +' : '🔴 -';
      return `${icon}${formatCurrency(t.amount)}: *${t.sub_category || t.category}* (${t.remarks || t.description}) [${t.member_name}]`;
    }).join('\n');

    return `📅 *Today's Transactions:*\n\n${list}\n\n💸 *Total Spent Today:* ${formatCurrency(totalSpent)}`;
  }

  // 8. UNDO
  if (lower === 'undo' || lower === 'cancel') {
    const undone = await db.undoLastTransaction();
    if (!undone) {
      return `⚠️ No recent transaction found to undo.`;
    }
    const stats = await db.getStats();
    return `🗑️ *Last Transaction Reverted!*
Reverted: ${undone.type === 'INCOME' ? '+' : '-'}${formatCurrency(undone.amount)} (${undone.sub_category || undone.category}) [${undone.member_name}]
💰 *Updated Balance:* ${formatCurrency(stats.currentBalance)}`;
  }

  // 9. Check for Family Handover first (e.g. "Father gave 3000 to brother")
  const handoverResult = await handleFamilyHandover(text, memberName);
  if (handoverResult) {
    return handoverResult;
  }

  // 10. Check for Friend Udhar Actions
  const friendResult = await handleFriendDues(text);
  if (friendResult) {
    return friendResult;
  }

  // 11. SPENDING FROM HANDED-OVER FAMILY FUNDS ("work: 1500 for diesel" or "personal: 100 tea")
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
  } else if (/^edu:\s*/i.test(cleanInput)) {
    forceType = 'EXPENSE';
    cleanInput = cleanInput.replace(/^edu:\s*/i, 'college ');
  }

  // 12. DETECT TYPE & DETAILS
  const isGrandfather = /grandfather|grandpa|dada|dadi|nana|nani|ajja|thatha/i.test(cleanInput);
  const isCropIncome = /sold cotton|cotton sale|paddy sale|crop sale|harvest income|dairy|milk bill|pm kisan/i.test(cleanInput);
  const isBankDeposit = /deposit|deposited|bank deposit|canara|gramin|manipur|manappuram|sbi/i.test(cleanInput) && !/fee|exam|from bank/i.test(cleanInput);
  const isFatherIncome = /father|dad|papa|appaji|uncle|chacha/i.test(cleanInput) && !/gave to|spent|paid/i.test(cleanInput);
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

  let remarks = cleanInput
    .replace(matchedStr, '')
    .replace(/^[+-/#]/, '')
    .replace(/\b(spent|paid|received|got|for|on|rs|inr|deposited|deposit|sold)\b/gi, '')
    .trim();

  const { category, subCategory } = detectCategoryAndSub(cleanInput, type, memberRole);
  if (!remarks) {
    remarks = subCategory || category;
  }

  // Attribution
  const activeMemberName = memberName || 'Shiva';
  const givenBy = isFatherIncome ? 'Father' : (isGrandfather ? 'Grandfather' : '');
  const givenTo = isFatherIncome ? activeMemberName : '';

  // Save transaction to DB
  await db.addTransaction({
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
  const studentData = fam.studentsSummary?.find(s => s.name.toLowerCase().includes(activeMemberName.toLowerCase())) || {};

  // Confirmation response
  if (type === 'INCOME') {
    let incomeHeader = '🎉 *Income / Receipt Recorded!*';
    if (category.includes('Agriculture')) incomeHeader = '🌾 *Crop Sale / Farm Income Recorded!*';
    if (category.includes('Bank Deposit')) incomeHeader = '🏦 *Bank Deposit Recorded!*';
    if (category.includes('Allocation')) incomeHeader = '👨‍👦 *Family Allocation Received!*';

    return `${incomeHeader}
💵 *Amount:* +${formatCurrency(amount)}
📁 *Category:* ${category}
🏷️ *Sub-Category:* ${subCategory}
📝 *Remarks:* ${remarks}
👤 *Member:* ${activeMemberName}

📊 *YOUR UPDATED RECORDS:*
${isStudent ? `💵 *Cash in Hand:* ${formatCurrency(studentData.cashInHand || 0)}\n` : ''}${fam.agriIncomeTotal > 0 ? `🌾 *Total Farm Income:* ${formatCurrency(fam.agriIncomeTotal)}\n` : ''}💳 *Joint Family Balance:* ${formatCurrency(stats.currentBalance)}`;
  } else {
    let expenseHeader = '✅ *Expense Recorded!*';
    if (category.includes('Student Education') || category.includes('Books')) expenseHeader = '📚 *Student Education Expense Recorded!*';
    if (category.includes('Agriculture')) expenseHeader = '🌾 *Farm Expense Recorded!*';
    if (category.includes('Health')) expenseHeader = '🏥 *Health & Medical Expense Recorded!*';
    if (isFamilyWorkSpend === 1) expenseHeader = '🚜 *Farm / Family Work Expense Recorded!*';

    return `${expenseHeader}
💸 *Amount:* -${formatCurrency(amount)}
📁 *Category:* ${category}
🏷️ *Sub-Category:* ${subCategory}
📝 *Remarks:* ${remarks}
👤 *Member:* ${activeMemberName}
${isFamilyWorkSpend === 1 ? '💡 *Deducted from Family Handed-Over Funds*\n' : ''}
📊 *${activeMemberName.toUpperCase()}'S UPDATED RECORDS:*
${isStudent ? `📚 *Education Spent:* ${formatCurrency(studentData.educationSpent || 0)}
💵 *Cash in Hand Left:* ${formatCurrency(studentData.cashInHand || 0)}
📉 *Total Spent:* ${formatCurrency(studentData.totalSpent || 0)}` : `☕ *Spent Today:* ${formatCurrency(stats.spentToday)}
🌾 *Total Farm Expenses:* ${formatCurrency(fam.agriExpenseTotal)}
💳 *Joint Family Balance:* ${formatCurrency(stats.currentBalance)}`}`;
  }
}

module.exports = {
  formatCurrency,
  extractAmount,
  detectCategoryAndSub,
  isFinancialIntent,
  handleMessage
};
