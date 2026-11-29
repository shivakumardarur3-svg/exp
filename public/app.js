// app.js - Client-side logic for Student Daily Expense, Family Support, Trading & Udhar Tracker

let categoriesData = { INCOME: [], EXPENSE: [] };
let categoryChartInstance = null;
let trendChartInstance = null;
let monthlyChartInstance = null;
let searchTimeout = null;
let currentDadReportText = '';

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
  await fetchCategories();
  await loadStats();
  await loadTransactions();
  startWhatsAppStatusPolling();
  registerPWA();
});

// Register PWA service worker
function registerPWA() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      // PWA service worker registration optional
    });
  }
}

// Format currency
function formatCurrency(amount) {
  const val = Number(amount) || 0;
  const prefix = val < 0 ? '-' : '';
  const num = Math.abs(val);
  return `${prefix}₹${num.toLocaleString('en-IN')}`;
}

// Format date
function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

// Fetch categories from API
async function fetchCategories() {
  try {
    const res = await fetch('/api/categories');
    const json = await res.json();
    if (json.success) {
      categoriesData = json.data;
      populateCategoryDropdowns();
    }
  } catch (err) {
    console.error('Failed to fetch categories:', err);
  }
}

// Populate Category Dropdowns
function populateCategoryDropdowns() {
  const filterCat = document.getElementById('filterCategory');
  const allCats = [...categoriesData.EXPENSE, ...categoriesData.INCOME];
  
  filterCat.innerHTML = `<option value="">All Categories</option>`;
  for (const cat of allCats) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    filterCat.appendChild(opt);
  }

  updateModalCategories();
  updateQuickCategories();
}

// Update quick add category select
function updateQuickCategories() {
  const type = document.getElementById('quickType')?.value || 'EXPENSE';
  const quickCat = document.getElementById('quickCategory');
  if (!quickCat) return;
  quickCat.innerHTML = '';

  const list = type === 'INCOME' ? categoriesData.INCOME : categoriesData.EXPENSE;
  for (const cat of list) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    quickCat.appendChild(opt);
  }
}

// Submit from Quick Add Bar
async function submitQuickAdd(e) {
  e.preventDefault();
  const type = document.getElementById('quickType').value;
  const amount = document.getElementById('quickAmount').value;
  const category = document.getElementById('quickCategory').value;
  const description = document.getElementById('quickDesc').value;

  try {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, amount, category, description, source: 'Web Dashboard' })
    });
    const json = await res.json();
    if (json.success) {
      document.getElementById('quickAmount').value = '';
      document.getElementById('quickDesc').value = '';
      await loadStats();
      await loadTransactions();
    } else {
      alert(json.error || 'Failed to save');
    }
  } catch (err) {
    console.error('Quick Add error:', err);
  }
}

// Update modal category select based on selected radio type
function updateModalCategories() {
  const type = document.querySelector('input[name="modalType"]:checked')?.value || 'EXPENSE';
  const modalCat = document.getElementById('modalCategory');
  if (!modalCat) return;
  modalCat.innerHTML = '';

  const list = type === 'INCOME' ? categoriesData.INCOME : categoriesData.EXPENSE;
  for (const cat of list) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    modalCat.appendChild(opt);
  }
}

// Load KPIs & Charts
async function loadStats() {
  try {
    const res = await fetch('/api/stats');
    const json = await res.json();
    if (!json.success) return;

    const stats = json.data;

    // Database Engine Badge
    const dbBadge = document.getElementById('dbBadge');
    if (dbBadge && stats.databaseEngine) {
      if (stats.databaseEngine === 'mysql') {
        dbBadge.textContent = '🐬 MySQL Workbench';
        dbBadge.className = 'text-xs font-medium px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30';
      } else {
        dbBadge.textContent = '📁 SQLite Local';
        dbBadge.className = 'text-xs font-medium px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 border border-slate-600';
      }
    }

    // 1. Wallet Balance KPI
    const balEl = document.getElementById('statBalance');
    balEl.textContent = formatCurrency(stats.currentBalance);
    if (stats.currentBalance < 0) {
      balEl.className = 'text-2xl font-extrabold text-rose-500';
      document.getElementById('statBalanceDesc').textContent = '⚠️ Negative balance! Check pending dues.';
    } else {
      balEl.className = 'text-2xl font-extrabold text-emerald-400';
      document.getElementById('statBalanceDesc').textContent = 'Net remaining in wallet';
    }

    // 2. Family Support (Father + Grandfather)
    const totalFamily = stats.totalFatherSupport + stats.totalGrandfatherSupport;
    document.getElementById('statFamilyTotal').textContent = formatCurrency(totalFamily);
    document.getElementById('statFatherSupport').textContent = formatCurrency(stats.totalFatherSupport);
    document.getElementById('statGrandfatherSupport').textContent = formatCurrency(stats.totalGrandfatherSupport);

    // 3. Monthly Budget & Safe Daily Spend Target
    document.getElementById('statSafeDailySpend').innerHTML = `${formatCurrency(stats.safeDailySpend)}<span class="text-xs text-slate-400 font-normal">/day</span>`;
    document.getElementById('statBudgetDaysLeft').textContent = `${stats.daysRemaining} days left`;
    document.getElementById('statBudgetRemaining').textContent = formatCurrency(stats.budgetRemaining);
    document.getElementById('statMonthlyBudget').textContent = formatCurrency(stats.monthlyBudget);
    
    const bar = document.getElementById('statBudgetBar');
    if (bar) {
      bar.style.width = `${Math.min(100, stats.budgetUsedPercent)}%`;
      bar.className = stats.budgetUsedPercent > 90 ? 'bg-rose-500 h-1.5 rounded-full' : (stats.budgetUsedPercent > 70 ? 'bg-amber-400 h-1.5 rounded-full' : 'bg-emerald-400 h-1.5 rounded-full');
    }

    // 4. Trading & Stocks KPI
    document.getElementById('statTradingInvested').textContent = formatCurrency(stats.tradingStats.totalInvested);
    document.getElementById('statTradingProfits').textContent = `+${formatCurrency(stats.tradingStats.totalProfits)}`;

    // 5. Friends Udhar KPI
    const netDue = stats.friendDuesSummary.netFriendBalance;
    const netDueEl = document.getElementById('statNetFriendDue');
    netDueEl.textContent = formatCurrency(netDue);
    if (netDue >= 0) {
      netDueEl.className = 'text-2xl font-extrabold text-purple-400';
    } else {
      netDueEl.className = 'text-2xl font-extrabold text-rose-400';
    }
    document.getElementById('statFriendToReceive').textContent = formatCurrency(stats.friendDuesSummary.totalLentPending);
    document.getElementById('statFriendToPay').textContent = formatCurrency(stats.friendDuesSummary.totalBorrowedPending);

    // Update Charts
    renderCharts(stats);

  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// Render or Update Chart.js Charts
function renderCharts(stats) {
  // 1. Category Chart (Doughnut)
  const catCanvas = document.getElementById('categoryChart');
  if (catCanvas) {
    const labels = stats.categoryExpensesMonth.map(c => c.category);
    const data = stats.categoryExpensesMonth.map(c => c.total);

    if (categoryChartInstance) categoryChartInstance.destroy();

    categoryChartInstance = new Chart(catCanvas, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['No expenses yet'],
        datasets: [{
          data: data.length ? data : [1],
          backgroundColor: [
            '#f43f5e', '#3b82f6', '#10b981', '#f59e0b',
            '#8b5cf6', '#06b6d4', '#ec4899', '#64748b'
          ],
          borderWidth: 2,
          borderColor: '#1e293b'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'right',
            labels: { color: '#94a3b8', font: { size: 10 } }
          }
        }
      }
    });
  }

  // 2. Daily Trend Chart (Bar)
  const trendCanvas = document.getElementById('trendChart');
  if (trendCanvas) {
    const trendLabels = stats.dailyTrend.map(d => d.date.slice(5));
    const trendData = stats.dailyTrend.map(d => d.total);

    if (trendChartInstance) trendChartInstance.destroy();

    trendChartInstance = new Chart(trendCanvas, {
      type: 'bar',
      data: {
        labels: trendLabels.length ? trendLabels : ['Today'],
        datasets: [{
          label: 'Daily Spent (₹)',
          data: trendData.length ? trendData : [0],
          backgroundColor: '#34d399',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { display: false } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: '#334155' } }
        },
        plugins: {
          legend: { display: false }
        }
      }
    });
  }

  // 3. Monthly Comparison Chart (Grouped Bar)
  const monthCanvas = document.getElementById('monthlyChart');
  if (monthCanvas) {
    const months = stats.monthlyComparison.map(m => m.month);
    const incomes = stats.monthlyComparison.map(m => m.income);
    const expenses = stats.monthlyComparison.map(m => m.expense);

    if (monthlyChartInstance) monthlyChartInstance.destroy();

    monthlyChartInstance = new Chart(monthCanvas, {
      type: 'bar',
      data: {
        labels: months.length ? months : ['This Month'],
        datasets: [
          {
            label: 'Family Support / Income (₹)',
            data: incomes.length ? incomes : [0],
            backgroundColor: '#3b82f6',
            borderRadius: 6
          },
          {
            label: 'Expenses (₹)',
            data: expenses.length ? expenses : [0],
            backgroundColor: '#f43f5e',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { display: false } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: '#334155' } }
        },
        plugins: {
          legend: { labels: { color: '#94a3b8' } }
        }
      }
    });
  }
}

// Load Transactions Table
async function loadTransactions() {
  const type = document.getElementById('filterType').value;
  const category = document.getElementById('filterCategory').value;
  const search = document.getElementById('filterSearch').value;

  const params = new URLSearchParams();
  if (type) params.append('type', type);
  if (category) params.append('category', category);
  if (search) params.append('search', search);

  try {
    const res = await fetch(`/api/transactions?${params.toString()}`);
    const json = await res.json();
    if (!json.success) return;

    renderTransactionsTable(json.data);
  } catch (err) {
    console.error('Failed to load transactions:', err);
  }
}

// Get Category Style Class
function getCategoryClass(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('grandfather') || cat.includes('dada') || cat.includes('nana')) return 'cat-grandfather';
  if (cat.includes('father') || cat.includes('income')) return 'cat-father';
  if (cat.includes('trading') || cat.includes('invest') || cat.includes('stock')) return 'cat-trading';
  if (cat.includes('friend') || cat.includes('udhar')) return 'cat-friend';
  if (cat.includes('fee') || cat.includes('college')) return 'cat-college';
  if (cat.includes('rent') || cat.includes('stay')) return 'cat-rent';
  if (cat.includes('food') || cat.includes('mess')) return 'cat-food';
  if (cat.includes('study') || cat.includes('book')) return 'cat-study';
  if (cat.includes('travel')) return 'cat-travel';
  if (cat.includes('personal')) return 'cat-personal';
  return 'cat-other';
}

// Render Transactions Table
function renderTransactionsTable(transactions) {
  const tbody = document.getElementById('txTableBody');
  if (!transactions || transactions.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-12 text-center text-slate-500">
          <p class="text-sm">No transactions found.</p>
          <p class="text-xs text-slate-600 mt-1">Send a message on WhatsApp or click "+ Add Entry" to record!</p>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = transactions.map(t => {
    const isIncome = t.type === 'INCOME';
    const typeBadge = isIncome
      ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">INCOME</span>`
      : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">EXPENSE</span>`;

    const catClass = getCategoryClass(t.category);
    const amountFormatted = (isIncome ? '+' : '-') + formatCurrency(t.amount);
    const amountColor = isIncome ? 'text-emerald-400 font-bold' : 'text-slate-100 font-semibold';

    return `
      <tr class="hover:bg-slate-800/50 transition border-b border-slate-700/30">
        <td class="py-3 px-4 text-slate-400 whitespace-nowrap">${formatDate(t.created_at)}</td>
        <td class="py-3 px-4">${typeBadge}</td>
        <td class="py-3 px-4">
          <span class="category-pill ${catClass}">${t.category}</span>
        </td>
        <td class="py-3 px-4 max-w-xs truncate" title="${t.description || ''}">
          ${t.description || '<span class="text-slate-500 italic">No notes</span>'}
        </td>
        <td class="py-3 px-4 whitespace-nowrap ${amountColor}">${amountFormatted}</td>
        <td class="py-3 px-4 text-slate-400">
          <span class="inline-flex items-center gap-1 text-[11px]">
            ${t.source === 'WhatsApp' ? '💬 WhatsApp' : '🌐 Web'}
          </span>
        </td>
        <td class="py-3 px-4 text-right">
          <button onclick="deleteTransaction(${t.id})" class="text-slate-500 hover:text-rose-400 transition p-1 rounded hover:bg-rose-500/10" title="Delete entry">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

// Delete Transaction
async function deleteTransaction(id) {
  if (!confirm('Are you sure you want to delete this transaction?')) return;
  try {
    const res = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      await loadStats();
      await loadTransactions();
    }
  } catch (err) {
    console.error('Delete error:', err);
  }
}

// Undo Last Transaction
async function undoLast() {
  try {
    const res = await fetch('/api/undo', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      alert(`Undone: ${json.data.type === 'INCOME' ? '+' : '-'}₹${json.data.amount} (${json.data.description || json.data.category})`);
      await loadStats();
      await loadTransactions();
    } else {
      alert(json.error || 'No transaction to undo');
    }
  } catch (err) {
    console.error('Undo error:', err);
  }
}

// Clear All Transactions (Wipe & Reset)
async function clearAllTransactions() {
  if (!confirm('⚠️ Are you sure you want to remove ALL transactions and friend dues? This will reset your database to 0.')) return;
  try {
    const res = await fetch('/api/transactions/clear-all', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      alert('✅ All transactions and friend dues removed! Database is fresh.');
      await loadStats();
      await loadTransactions();
      if (!document.getElementById('tab-friends').classList.contains('hidden')) {
        loadFriendDues();
      }
      if (!document.getElementById('tab-trading').classList.contains('hidden')) {
        loadTradingPortfolio();
      }
    } else {
      alert(json.error || 'Failed to clear');
    }
  } catch (err) {
    console.error('Clear all error:', err);
  }
}

// Debounce search
function debounceSearch() {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    loadTransactions();
  }, 300);
}

/**
 * -----------------------------------------------------------------------------
 * Friends & Udhar Tracker UI Logic
 * -----------------------------------------------------------------------------
 */

async function loadFriendDues() {
  const statusFilter = document.getElementById('filterDueStatus')?.value || '';
  try {
    const url = statusFilter ? `/api/dues?status=${statusFilter}` : '/api/dues';
    const res = await fetch(url);
    const json = await res.json();
    if (!json.success) return;

    // Render Summary Cards
    const summaryCards = document.getElementById('friendSummaryCards');
    if (summaryCards) {
      const s = json.summary;
      summaryCards.innerHTML = `
        <div class="bg-slate-800/90 border border-slate-700/60 rounded-xl p-4">
          <span class="text-xs text-slate-400">Total Friends Owe You</span>
          <div class="text-xl font-bold text-emerald-400 mt-1">${formatCurrency(s.totalLentPending)}</div>
          <p class="text-[10px] text-slate-500 mt-0.5">Money to receive from friends</p>
        </div>
        <div class="bg-slate-800/90 border border-slate-700/60 rounded-xl p-4">
          <span class="text-xs text-slate-400">Total You Owe Friends</span>
          <div class="text-xl font-bold text-rose-400 mt-1">${formatCurrency(s.totalBorrowedPending)}</div>
          <p class="text-[10px] text-slate-500 mt-0.5">Money to return to friends</p>
        </div>
        <div class="bg-slate-800/90 border border-slate-700/60 rounded-xl p-4">
          <span class="text-xs text-slate-400">Net Friends Balance</span>
          <div class="text-xl font-bold ${s.netFriendBalance >= 0 ? 'text-purple-400' : 'text-rose-400'} mt-1">${formatCurrency(s.netFriendBalance)}</div>
          <p class="text-[10px] text-slate-500 mt-0.5">${s.netFriendBalance >= 0 ? 'You are in profit with friends' : 'You have pending debt with friends'}</p>
        </div>
      `;
    }

    // Render Table
    const tbody = document.getElementById('duesTableBody');
    if (!tbody) return;

    if (!json.data || json.data.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="py-8 text-center text-slate-500">
            No friend dues found. Click "+ Add Due / Lent" or send "lent 200 rahul" on WhatsApp!
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = json.data.map(d => {
      const isLent = d.type === 'LENT';
      const isPending = d.status === 'PENDING';
      const typeBadge = isLent
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">🟢 LENT (Owes you)</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">🔴 BORROWED (You owe)</span>`;

      const statusBadge = isPending
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">PENDING</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700 text-slate-400">SETTLED</span>`;

      const settleBtn = isPending
        ? `<button onclick="settleFriendDue(${d.id})" class="bg-emerald-600/30 hover:bg-emerald-600 text-emerald-300 hover:text-white px-2 py-1 rounded text-[11px] font-medium transition">✓ Mark Settled</button>`
        : `<span class="text-slate-500 text-[11px]">Settled ${formatDate(d.settled_at)}</span>`;

      return `
        <tr class="hover:bg-slate-800/50 transition border-b border-slate-700/30">
          <td class="py-3 px-4 text-slate-400 whitespace-nowrap">${formatDate(d.created_at)}</td>
          <td class="py-3 px-4 font-bold text-white">${d.friend_name}</td>
          <td class="py-3 px-4">${typeBadge}</td>
          <td class="py-3 px-4 font-extrabold text-white">${formatCurrency(d.amount)}</td>
          <td class="py-3 px-4 text-slate-300">${d.reason || 'General'}</td>
          <td class="py-3 px-4">${statusBadge}</td>
          <td class="py-3 px-4 text-right space-x-1">
            ${settleBtn}
            <button onclick="deleteFriendDue(${d.id})" class="text-slate-500 hover:text-rose-400 transition p-1" title="Delete">✕</button>
          </td>
        </tr>
      `;
    }).join('');

  } catch (err) {
    console.error('Failed to load friend dues:', err);
  }
}

async function submitFriendDue(e) {
  e.preventDefault();
  const type = document.querySelector('input[name="dueType"]:checked').value;
  const friend_name = document.getElementById('dueFriendName').value.trim();
  const amount = document.getElementById('dueAmount').value;
  const reason = document.getElementById('dueReason').value.trim();

  try {
    const res = await fetch('/api/dues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ friend_name, type, amount, reason })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('dueModal');
      document.getElementById('addDueForm').reset();
      await loadFriendDues();
      await loadStats();
      await loadTransactions();
    } else {
      alert(json.error || 'Failed to save due');
    }
  } catch (err) {
    console.error('Submit due error:', err);
  }
}

async function settleFriendDue(id) {
  try {
    const res = await fetch(`/api/dues/${id}/settle`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      await loadFriendDues();
      await loadStats();
      await loadTransactions();
    }
  } catch (err) {
    console.error('Settle error:', err);
  }
}

async function deleteFriendDue(id) {
  if (!confirm('Are you sure you want to delete this due record?')) return;
  try {
    const res = await fetch(`/api/dues/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      await loadFriendDues();
      await loadStats();
    }
  } catch (err) {
    console.error('Delete due error:', err);
  }
}

/**
 * -----------------------------------------------------------------------------
 * Trading & Stocks Portfolio UI Logic
 * -----------------------------------------------------------------------------
 */

async function loadTradingPortfolio() {
  try {
    const res = await fetch('/api/trading');
    const json = await res.json();
    if (!json.success) return;

    const t = json.data;
    document.getElementById('tradingTotalInvested').textContent = formatCurrency(t.totalInvested);
    document.getElementById('tradingTotalProfits').textContent = `+${formatCurrency(t.totalProfits)}`;
    document.getElementById('tradingNetCapital').textContent = formatCurrency(t.netTradingCapital);

    const tbody = document.getElementById('tradingTableBody');
    if (!tbody) return;

    if (!t.recentTrading || t.recentTrading.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="py-8 text-center text-slate-500">
            No trading transactions recorded yet. Send "invested 3000 in trading" or "trading profit 1200" on WhatsApp!
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = t.recentTrading.map(row => {
      const isIncome = row.type === 'INCOME';
      const badge = isIncome
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400">PROFIT / GAIN</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-400">CAPITAL INVESTED</span>`;
      const amountColor = isIncome ? 'text-emerald-400' : 'text-slate-200';

      return `
        <tr class="hover:bg-slate-800/50 transition border-b border-slate-700/30">
          <td class="py-3 px-4 text-slate-400">${formatDate(row.created_at)}</td>
          <td class="py-3 px-4">${badge}</td>
          <td class="py-3 px-4 font-bold ${amountColor}">${(isIncome ? '+' : '-') + formatCurrency(row.amount)}</td>
          <td class="py-3 px-4 text-slate-300">${row.description || row.category}</td>
        </tr>
      `;
    }).join('');

  } catch (err) {
    console.error('Failed to load trading portfolio:', err);
  }
}

/**
 * -----------------------------------------------------------------------------
 * Dad & Family Accountability Report Logic
 * -----------------------------------------------------------------------------
 */

async function loadDadReport() {
  try {
    const res = await fetch('/api/reports/dad');
    const json = await res.json();
    if (!json.success) return;

    const r = json.data;
    let catLines = '';
    for (const c of r.categories) {
      catLines += `• ${c.category.padEnd(26)} : ${formatCurrency(c.total)}\n`;
    }

    const reportText = 
`👨‍👦 STUDENT MONTHLY FAMILY ACCOUNTABILITY REPORT
📅 Period: ${r.monthName}
────────────────────────────────────────────────────
📥 FAMILY SUPPORT RECEIVED:
• Father Support       : ${formatCurrency(r.fatherThisMonth)}
• Grandfather Support  : ${formatCurrency(r.grandFatherThisMonth)}
💰 Total Family Support : ${formatCurrency(r.totalFamilySupportThisMonth)}
────────────────────────────────────────────────────
📤 EXPENDITURES SUMMARY:
${catLines || 'No expenses recorded yet.\n'}
────────────────────────────────────────────────────
💸 Total Spent This Month     : ${formatCurrency(r.spentThisMonth)}
💳 Remaining Wallet Balance   : ${formatCurrency(r.currentBalance)}
${r.tradingInvested > 0 ? `📈 Invested in Trading Account : ${formatCurrency(r.tradingInvested)}\n` : ''}────────────────────────────────────────────────────
✅ Verified with Student Daily Expense Tracker.`;

    currentDadReportText = reportText;
    const container = document.getElementById('dadReportContainer');
    if (container) {
      container.textContent = reportText;
    }
  } catch (err) {
    console.error('Failed to load dad report:', err);
  }
}

function copyDadReport() {
  if (!currentDadReportText) return;
  navigator.clipboard.writeText(currentDadReportText).then(() => {
    alert('✅ Report copied to clipboard! You can now paste and send it to your Dad on WhatsApp.');
  }).catch(() => {
    alert('Please copy the text manually from the screen.');
  });
}

/**
 * -----------------------------------------------------------------------------
 * Budget Setting Logic
 * -----------------------------------------------------------------------------
 */

async function submitBudget(e) {
  e.preventDefault();
  const monthly_budget = parseFloat(document.getElementById('inputMonthlyBudget').value);
  if (isNaN(monthly_budget) || monthly_budget <= 0) return;

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monthly_budget })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('budgetModal');
      await loadStats();
    }
  } catch (err) {
    console.error('Update budget error:', err);
  }
}

// Tab Switching
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active', 'text-emerald-400', 'border-b-2', 'border-emerald-400');
    btn.classList.add('text-slate-400');
  });
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.add('hidden'));

  const activeBtn = document.getElementById(`tabBtn-${tabName}`);
  const activePane = document.getElementById(`tab-${tabName}`);
  if (activeBtn) {
    activeBtn.classList.add('active', 'text-emerald-400', 'border-b-2', 'border-emerald-400');
    activeBtn.classList.remove('text-slate-400');
  }
  if (activePane) {
    activePane.classList.remove('hidden');
  }

  // Load specific tab data on switch
  if (tabName === 'friends') loadFriendDues();
  if (tabName === 'trading') loadTradingPortfolio();
  if (tabName === 'dadreport') loadDadReport();
}

// Modal Control
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}
function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

// Submit Transaction from Modal
async function submitTransaction(e) {
  e.preventDefault();
  const type = document.querySelector('input[name="modalType"]:checked').value;
  const amount = document.getElementById('modalAmount').value;
  const category = document.getElementById('modalCategory').value;
  const description = document.getElementById('modalDesc').value;
  const payment_method = document.getElementById('modalPayment').value;

  try {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, amount, category, description, payment_method })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('addModal');
      document.getElementById('addTxForm').reset();
      await loadStats();
      await loadTransactions();
    } else {
      alert(json.error || 'Failed to save transaction');
    }
  } catch (err) {
    console.error('Submit error:', err);
  }
}

// Export CSV
function exportCSV() {
  window.location.href = '/api/export/csv';
}

// WhatsApp Status Polling
function startWhatsAppStatusPolling() {
  async function check() {
    try {
      const res = await fetch('/api/whatsapp/status');
      const json = await res.json();
      if (!json.success) return;

      const { status, hasQR, qrDataURL, user } = json.data;

      const dot = document.getElementById('waStatusDot');
      const text = document.getElementById('waStatusText');
      const qrLoading = document.getElementById('qrLoading');
      const qrContainer = document.getElementById('qrContainer');
      const qrImage = document.getElementById('qrImage');
      const qrConnected = document.getElementById('qrConnected');
      const waConnectedUser = document.getElementById('waConnectedUser');

      if (status === 'connected') {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400';
        text.textContent = 'WhatsApp Connected';
        qrLoading.classList.add('hidden');
        qrContainer.classList.add('hidden');
        qrConnected.classList.remove('hidden');
        if (user) {
          waConnectedUser.textContent = `Connected as ${user.name || user.id}. Listening 24/7 for expense messages!`;
        }
      } else if (hasQR && qrDataURL) {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse';
        text.textContent = 'Scan QR to Link';
        qrLoading.classList.add('hidden');
        qrConnected.classList.add('hidden');
        qrContainer.classList.remove('hidden');
        qrImage.src = qrDataURL;
      } else {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-slate-500';
        text.textContent = 'Connecting WhatsApp...';
        qrConnected.classList.add('hidden');
        qrContainer.classList.add('hidden');
        qrLoading.classList.remove('hidden');
      }
    } catch (err) {
      // offline / starting up
    }
  }

  check();
  setInterval(check, 3000);
}

// Reset WhatsApp Session to generate a fresh QR Code
async function resetWhatsAppQR() {
  if (!confirm('This will clear any old WhatsApp pairing and generate a fresh QR Code. Continue?')) return;
  try {
    document.getElementById('qrLoading').classList.remove('hidden');
    document.getElementById('qrContainer').classList.add('hidden');
    document.getElementById('qrConnected').classList.add('hidden');
    
    const res = await fetch('/api/whatsapp/reset', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      // Polling will detect the new QR in 2-3 seconds
    } else {
      alert(json.error || 'Failed to reset WhatsApp session');
    }
  } catch (err) {
    console.error('Reset WhatsApp error:', err);
  }
}

// Simulated WhatsApp Message in Web Browser
async function sendSimulatedMessage(e) {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;

  const chatMessages = document.getElementById('chatMessages');

  // Append user bubble
  const userBubble = document.createElement('div');
  userBubble.className = 'flex items-start justify-end gap-2';
  userBubble.innerHTML = `
    <div class="bg-emerald-600 text-white p-3 rounded-2xl rounded-tr-none max-w-[85%]">
      ${msg}
    </div>
  `;
  chatMessages.appendChild(userBubble);
  input.value = '';
  chatMessages.scrollTop = chatMessages.scrollHeight;

  try {
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg })
    });
    const json = await res.json();
    if (json.success) {
      // Append bot bubble
      const botBubble = document.createElement('div');
      botBubble.className = 'flex items-start gap-2';
      botBubble.innerHTML = `
        <div class="bg-slate-800 border border-slate-700 text-slate-200 p-3 rounded-2xl rounded-tl-none max-w-[85%] whitespace-pre-line">
          ${json.reply}
        </div>
      `;
      chatMessages.appendChild(botBubble);
      chatMessages.scrollTop = chatMessages.scrollHeight;

      // Refresh stats and table
      await loadStats();
      await loadTransactions();
      if (!document.getElementById('tab-friends').classList.contains('hidden')) {
        loadFriendDues();
      }
      if (!document.getElementById('tab-trading').classList.contains('hidden')) {
        loadTradingPortfolio();
      }
    }
  } catch (err) {
    console.error('Simulate error:', err);
  }
}
