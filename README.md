# 🎓 Engineering Student Daily Expense & Father Support Tracker

A **100% Free, Local, 24/7 Live Expense & Income Tracking System** created specifically for engineering students living in hostels or rented rooms.

---

## 🌟 Key Features

1. **💬 WhatsApp Integration (Zero Paid API, No Meta Credit Card Needed)**
   - Connects directly with your existing personal WhatsApp number via **Linked Devices QR Code**.
   - Just send a message to yourself or in a private group, and the bot automatically records it and replies with your **instant remaining balance**!

2. **👨‍👦 Father Income / Support & College Benchmark Tracking**
   - Track every rupee received from your father (`+5000 father`, `received 10000 dad for college fee`).
   - Keeps a running total of father support this month vs all-time.
   - Accurately tracks college semester fees, exam fees, room rent, mess food, daily tea, xerox/notes, and personal utilities.

3. **📊 Real-time Web Analytics Dashboard (`http://localhost:3000`)**
   - **Wallet Balance KPI**: Live net amount (Total Father & other income minus all expenses).
   - **Category Doughnut Chart**: Visual breakdown (Rent vs College vs Food vs Personal).
   - **Daily Spending Trend**: Tracks where your daily pocket money is going.
   - **Monthly Comparison**: Month-by-month income vs expenses.
   - **Filter & Search**: Quickly find previous transactions (e.g. search "room rent" or "exam fee").
   - **1-Click CSV/Excel Export**: Download a spreadsheet of all your records anytime to share with parents or for your own budgeting.

4. **📁 100% Free & Local SQLite Database (`expenses.db`)**
   - Zero cloud subscription fees.
   - All your data is safely saved on your computer permanently. Never loses data even if your computer restarts.

---

## 🚀 Quick Start (How to Run)

### Option 1: Double-click Windows Launcher
Simply double-click the **`start.bat`** file in this folder. It will start the server and open your dashboard in your browser at `http://localhost:3000`.

### Option 2: Run via Terminal
```bash
npm start
# or: node server.js
```

---

## 📱 How to Pair Your WhatsApp

1. Start the server (run `node server.js` or `start.bat`).
2. Open **WhatsApp** on your mobile phone.
3. Tap **⋮ (Three dots)** on Android or **Settings** on iPhone.
4. Tap **Linked Devices** -> **Link a Device**.
5. Point your phone camera at the QR code shown in your **Terminal** or on the **Web Dashboard** at `http://localhost:3000`.
6. Once connected, your credentials are saved in `auth_info_baileys/`. You **never** need to scan the QR code again unless you log out!

---

## 💬 WhatsApp Message Cheat-Sheet

You can send messages directly in WhatsApp (**Message Yourself** or in a private group):

### 💸 Recording Daily Expenses:
| Message You Type | What It Does |
|---|---|
| `50 chai` or `spent 50 tea` | Records ₹50 under **Food & Mess** |
| `canteen 120 lunch` | Records ₹120 under **Food & Mess** |
| `rent 4500 nov room rent` | Records ₹4500 under **Room Rent & Stay** |
| `college fees 25000 sem 4` | Records ₹25,000 under **College Fees & Exams** |
| `books 450 engineering maths` | Records ₹450 under **College Work & Study** |
| `xerox 40 notes` | Records ₹40 under **College Work & Study** |
| `bus 30 to college` | Records ₹30 under **Travel & Transport** |
| `recharge 299 jio` | Records ₹299 under **Personal & Utilities** |
| `medicine 150 cough syrup` | Records ₹150 under **Medical & Health** |

### 💵 Recording Father Support / Income:
| Message You Type | What It Does |
|---|---|
| `+5000 father` | Adds ₹5,000 to **Father Support** & increases balance |
| `received 10000 from dad for college fee` | Records ₹10,000 from Father |
| `got 3500 papa for room rent` | Records ₹3,500 from Father |
| `stipend 2500` | Records ₹2,500 under **Scholarship / Stipend** |
| `+500 friend returned borrowed money` | Records ₹500 under **Friend / Refund** |

### 📊 Instant Commands:
| Command | Bot Reply |
|---|---|
| `bal` or `balance` | Shows your live wallet balance, total father support, and month spend |
| `today` | Lists all expenses made today + today's total |
| `month` or `summary` | Category-wise expense breakdown for the current month |
| `undo` | Deletes your last entered transaction (in case of a typo) |
| `help` | Shows instructions and example messages |

---

## 🔄 Keeping It Running 24/7 in Background

### On your Laptop / PC (Zero Cost):
You can keep it running silently in the background without keeping a terminal window open using `pm2`:
```bash
npm install -g pm2
pm2 start server.js --name "expense-tracker"
pm2 save
pm2 startup
```
This ensures that whenever your computer turns on, your expense tracker automatically boots in the background!

---

## 🛡️ Privacy & Backup
- **Where is my data?** All transactions are stored in `expenses.db` in this folder.
- **Backup**: Simply copy `expenses.db` to your Google Drive or Pendrive anytime, or click **Export CSV** on the dashboard.
# daily
# daily
# daily-student
# daily-student
