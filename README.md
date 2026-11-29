# 🎓 Student Expense, Family Support, Trading & Udhar Tracker

A **100% Free, Local, 24/7 Expense, Family Support & Trading Tracker** built specifically for engineering students with **WhatsApp Multi-Device Bot** and a **Web Analytics Dashboard**.

---

## 🌟 Key Features

### 1. 💬 WhatsApp Integration (Zero Paid API, No Meta Credit Card Needed)
- Connects directly with your existing personal WhatsApp number via **Linked Devices QR Code**.
- Send messages to yourself or in a private chat; the bot records them instantly and replies with your **live remaining balance** and daily budget limit!

### 2. 👴👨‍👦 Family Support Tracking (Father & Grandfather)
- Track pocket money from your **Father** (`+5000 father`, `received 10000 dad for college fee`).
- Track gifts and trading capital from your **Grandfather** (`+10000 grandfather`, `got 5000 dada for trading`).
- Keeps individual and combined running totals of all family support.

### 3. 📈 Trading & Investment Portfolio Tracker
- Track capital deposited into your trading/demat accounts (`invested 5000 in zerodha`, `added 3000 groww`).
- Track realized trading profits (`trading profit 1500`, `profit 2000 stocks`).
- Instant portfolio status on WhatsApp with the `trading` command.

### 4. 🤝 Friends & Roommate "Udhar" / Split Tracker
- Never forget money lent to friends or canteen splits!
- **Lend to friend:** `lent 200 rahul for lunch` or `gave 500 amit`.
- **Borrow from friend:** `borrowed 500 suresh`.
- **Settle dues:** `rahul returned 200` or `settled rahul`.
- **Check pending balances:** Send `udhar` or `dues` to see who owes you and what you owe.

### 5. 🎯 Monthly Pocket Money Budget & "Safe Daily Spend"
- Set a budget: `budget 8000`.
- Automatically calculates:
  $$\text{Safe Daily Spend} = \frac{\text{Remaining Budget}}{\text{Days Left in Month}}$$
- Tells you how much you can safely spend today without running out of money before the month ends!

### 6. 👨‍👦 1-Click "Accountability Report for Dad"
- Type `dad report` or click **"Copy for WhatsApp"** on the dashboard.
- Generates a neat, respectful summary table showing total family support received vs major expenditures (Fees, Rent, Food, Books, Trading).

### 7. 🌙 Automated 10:00 PM Daily Night Wrap-Up
- At 10:00 PM every night, the bot automatically sends you a summary of what you spent today and your safe spending limit for tomorrow.

### 8. 📊 Real-time Web Analytics Dashboard (`http://localhost:3000`)
- **KPI Metrics:** Wallet Balance, Family Support, Safe Daily Spend meter, Trading Capital, Friends Udhar.
- **Dedicated Tabs:** Transactions, Visual Analytics, Friends & Udhar Manager, Trading Portfolio, Dad Report, and Web Simulator.
- **PWA Support:** Install directly on your Android / iPhone home screen as an app!
- **1-Click CSV Export:** Export all records to Excel anytime.

---

## 🚀 Quick Start

### Start the Server:
Double-click **`start.bat`** (or run `node server.js`).
Your dashboard will open at `http://localhost:3000`.

### Pair Your WhatsApp:
1. Open the dashboard at `http://localhost:3000`.
2. Go to the **WhatsApp QR** tab.
3. Open WhatsApp on your phone $\rightarrow$ **Settings** $\rightarrow$ **Linked Devices** $\rightarrow$ **Link a Device**.
4. Scan the QR code. Once paired, it stays connected 24/7!

---

## 💬 WhatsApp Message Cheat-Sheet

| What You Type | Category / Action |
|---|---|
| `50 chai` or `spent 50 tea` | Food & Mess |
| `canteen 120 lunch` | Food & Mess |
| `rent 4500 nov room rent` | Room Rent & Stay |
| `college fees 25000 semester` | College Fees & Exams |
| `books 450 engineering maths` | College Work & Study |
| `recharge 299 jio` | Personal & Utilities |
| `+5000 father` | Father Support / Pocket Money |
| `+10000 grandfather` | Grandfather Support / Family Gift |
| `invested 5000 zerodha` | Trading & Investments (Outflow) |
| `trading profit 1500` | Trading Profits / Gains (Inflow) |
| `lent 200 rahul for lunch` | Records ₹200 owed by Rahul |
| `borrowed 500 amit` | Records ₹500 you owe Amit |
| `rahul returned 200` | Clears ₹200 debt with Rahul |
| `udhar` or `dues` | Shows friend balances list |
| `budget 8000` | Sets monthly budget to ₹8,000 |
| `budget` | Shows safe daily spend allowance |
| `trading` | Shows trading portfolio summary |
| `dad report` | Generates parent accountability report |
| `bal` or `balance` | Wallet balance & totals |
| `today` | List of today's expenses |
| `month` | Current month breakdown |
| `undo` | Deletes last entered mistake |

---

## 🔄 Running 24/7 Continuously
- Double click **`install-auto-start.bat`** to start silently on Windows boot.
- Double click **`stop-server.bat`** anytime to stop the background process.
