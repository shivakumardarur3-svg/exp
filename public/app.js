// app.js - Client-side logic for Student Daily Expense Tracker

let categoriesData = { INCOME: [], EXPENSE: [] };
let categoryChartInstance = null;
let trendChartInstance = null;
let monthlyChartInstance = null;
let searchTimeout = null;

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
  await fetchCategories();
  await loadStats();
  await loadTransactions();
  startWhatsAppStatusPolling();
});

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

    // Update KPI Cards
    const balEl = document.getElementById('statBalance');
    balEl.textContent = formatCurrency(stats.currentBalance);
    if (stats.currentBalance < 0) {
      balEl.className = 'text-2xl lg:text-3xl font-extrabold text-rose-500';
      document.getElementById('statBalanceDesc').textContent = '⚠️ Negative balance! Expenses exceed money received.';
    } else {
      balEl.className = 'text-2xl lg:text-3xl font-extrabold text-emerald-400';
      document.getElementById('statBalanceDesc').textContent = 'Net remaining wallet amount';
    }

    document.getElementById('statFatherSupport').textContent = formatCurrency(stats.totalFatherSupport);
    document.getElementById('statFatherMonth').textContent = formatCurrency(stats.fatherThisMonth);
    document.getElementById('statMonthExpense').textContent = formatCurrency(stats.spentThisMonth);
    document.getElementById('statTodayExpense').textContent = formatCurrency(stats.spentToday);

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
            label: 'Income / Father Support (₹)',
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
  if (cat.includes('father') || cat.includes('income')) return 'cat-father';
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

// Debounce search
function debounceSearch() {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    loadTransactions();
  }, 300);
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
    }
  } catch (err) {
    console.error('Simulate error:', err);
  }
}
