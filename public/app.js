// app.js - Client-Side Controller for Family Agriculture, Student Expense & Multi-Session WhatsApp Manager

let categoriesData = { INCOME: [], EXPENSE: [] };
let subCategoriesData = {};
let activeTab = 'familyhub';
let activeSessionId = 'shiva';
let categoryChartInstance = null;
let trendChartInstance = null;
let monthlyChartInstance = null;
let searchTimeout = null;
let currentDadReportText = '';

// Initialize application on load
document.addEventListener('DOMContentLoaded', async () => {
  await fetchCategories();
  await loadStats();
  await loadTransactions();
  await loadFamilyHub();
  startWhatsAppStatusPolling();
  registerPWA();
});

function registerPWA() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

function formatCurrency(amount) {
  const val = Number(amount) || 0;
  const prefix = val < 0 ? '-' : '';
  const num = Math.abs(val);
  return `${prefix}₹${num.toLocaleString('en-IN')}`;
}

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

// Tab Switching
function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('.tab-btn').forEach(el => {
    el.classList.remove('active', 'text-emerald-400', 'border-b-2', 'border-emerald-400');
    el.classList.add('text-slate-400');
  });

  const targetPane = document.getElementById(`tab-${tabId}`);
  const targetBtn = document.getElementById(`tabBtn-${tabId}`);
  if (targetPane) targetPane.classList.remove('hidden');
  if (targetBtn) {
    targetBtn.classList.add('active', 'text-emerald-400', 'border-b-2', 'border-emerald-400');
    targetBtn.classList.remove('text-slate-400');
  }

  if (tabId === 'familyhub') loadFamilyHub();
  if (tabId === 'transactions') loadTransactions();
  if (tabId === 'dadreport') loadDadReport();
  if (tabId === 'friends') loadFriendDues();
  if (tabId === 'trading') loadTrading();
  if (tabId === 'whatsapp') pollWhatsAppSessions();
}

// Modal Handlers
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

// Fetch Categories & Sub-Categories
async function fetchCategories() {
  try {
    const res = await fetch('/api/categories');
    const json = await res.json();
    if (json.success) {
      categoriesData = json.data;
      subCategoriesData = json.subcategories || {};
      populateCategoryDropdowns();
    }
  } catch (err) {
    console.error('Failed to fetch categories:', err);
  }
}

function populateCategoryDropdowns() {
  const filterCat = document.getElementById('filterCategory');
  const allCats = [...categoriesData.EXPENSE, ...categoriesData.INCOME];
  
  if (filterCat) {
    filterCat.innerHTML = `<option value="">All Categories</option>`;
    for (const cat of allCats) {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      filterCat.appendChild(opt);
    }
  }

  updateModalCategories();
  updateQuickCategories();
}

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

  updateModalSubCategories();
}

function updateModalSubCategories() {
  const cat = document.getElementById('modalCategory')?.value;
  const subSelect = document.getElementById('modalSubCategory');
  if (!subSelect) return;
  subSelect.innerHTML = '<option value="">(Auto or None)</option>';

  const subs = subCategoriesData[cat] || [];
  for (const s of subs) {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    subSelect.appendChild(opt);
  }
}

// Quick Add Entry
async function submitQuickAdd(e) {
  e.preventDefault();
  const member_name = document.getElementById('quickMember').value;
  const type = document.getElementById('quickType').value;
  const amount = document.getElementById('quickAmount').value;
  const category = document.getElementById('quickCategory').value;
  const remarks = document.getElementById('quickDesc').value;

  try {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ member_name, type, amount, category, remarks, description: remarks })
    });
    const json = await res.json();
    if (json.success) {
      document.getElementById('quickAmount').value = '';
      document.getElementById('quickDesc').value = '';
      await loadStats();
      await loadTransactions();
      await loadFamilyHub();
    } else {
      alert(json.error || 'Failed to save');
    }
  } catch (err) {
    console.error('Quick Add error:', err);
  }
}

// Submit Full Modal Transaction
async function submitTransaction(e) {
  e.preventDefault();
  const member_name = document.getElementById('modalMember').value;
  const type = document.querySelector('input[name="modalType"]:checked').value;
  const amount = document.getElementById('modalAmount').value;
  const category = document.getElementById('modalCategory').value;
  const sub_category = document.getElementById('modalSubCategory').value;
  const remarks = document.getElementById('modalDesc').value;
  const payment_method = document.getElementById('modalPayment').value;

  try {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ member_name, type, amount, category, sub_category, remarks, description: remarks, payment_method })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('addModal');
      document.getElementById('addTxForm').reset();
      await loadStats();
      await loadTransactions();
      await loadFamilyHub();
    } else {
      alert(json.error || 'Failed to add');
    }
  } catch (err) {
    console.error('Add transaction error:', err);
  }
}

// Submit Handover Funds (Father giving money to member)
async function submitHandover(e) {
  e.preventDefault();
  const from_member = document.getElementById('handoverFrom').value;
  const to_member = document.getElementById('handoverTo').value;
  const amount = document.getElementById('handoverAmount').value;
  const purpose = document.getElementById('handoverPurpose').value;

  try {
    const res = await fetch('/api/family/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from_member, to_member, amount, purpose })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('handoverModal');
      document.getElementById('handoverForm').reset();
      await loadStats();
      await loadFamilyHub();
      await loadTransactions();
    } else {
      alert(json.error || 'Failed to record handover');
    }
  } catch (err) {
    console.error('Handover error:', err);
  }
}

// Submit Family Member
async function submitMember(e) {
  e.preventDefault();
  const name = document.getElementById('memName').value;
  const phone = document.getElementById('memPhone').value;
  const role = document.getElementById('memRole').value;
  const notes = document.getElementById('memNotes').value;

  try {
    const res = await fetch('/api/family/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, phone, role, notes })
    });
    const json = await res.json();
    if (json.success) {
      closeModal('memberModal');
      document.getElementById('memberForm').reset();
      await loadFamilyHub();
    } else {
      alert(json.error || 'Failed to save member');
    }
  } catch (err) {
    console.error('Member error:', err);
  }
}

// Load KPIs & Charts
async function loadStats() {
  try {
    const res = await fetch('/api/stats');
    const json = await res.json();
    if (!json.success) return;

    const stats = json.data;
    const fam = stats.familySummary || {};

    // DB Engine Badge
    const dbBadge = document.getElementById('dbBadge');
    if (dbBadge) {
      if (stats.databaseEngine === 'mysql') {
        dbBadge.textContent = '🐬 MySQL Workbench';
        dbBadge.className = 'text-xs font-medium px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20';
      } else {
        dbBadge.textContent = '📦 Local SQLite';
        dbBadge.className = 'text-xs font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20';
      }
    }

    // Top KPIs
    document.getElementById('statBalance').textContent = formatCurrency(stats.currentBalance);
    document.getElementById('statAgriExpense').textContent = formatCurrency(fam.agriExpenseTotal || 0);
    document.getElementById('statAgriIncome').textContent = formatCurrency(fam.agriIncomeTotal || 0);
    document.getElementById('statHealthExpense').textContent = formatCurrency(fam.healthExpenseTotal || 0);
    document.getElementById('statBankDeposits').textContent = formatCurrency(fam.bankDepositTotal || 0);
    
    const cashInHand = fam.transfersSummary ? fam.transfersSummary.totalHandoverRemaining : 0;
    document.getElementById('statCashInHand').textContent = formatCurrency(cashInHand);

    // Render Charts
    renderCategoryChart(stats.categoryExpensesMonth || []);
    renderTrendChart(stats.dailyTrend || []);
    renderMonthlyChart(stats.monthlyComparison || []);

  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// Load Family & Agriculture Hub Data
async function loadFamilyHub() {
  try {
    const res = await fetch('/api/family/summary');
    const json = await res.json();
    if (!json.success) return;

    const fam = json.data;

    // 1. Agriculture Net
    const netAgri = (fam.agriIncomeTotal || 0) - (fam.agriExpenseTotal || 0);
    const hubAgriNet = document.getElementById('hubAgriNet');
    if (hubAgriNet) {
      hubAgriNet.textContent = `Net Farm: ${formatCurrency(netAgri)}`;
      hubAgriNet.className = netAgri >= 0 
        ? 'text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold'
        : 'text-xs px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 font-bold';
    }

    // Farm Expenses Subcategory list
    const expenseContainer = document.getElementById('hubAgriExpenseList');
    if (expenseContainer) {
      expenseContainer.innerHTML = '';
      if (!fam.agriExpenseSubcategories || fam.agriExpenseSubcategories.length === 0) {
        expenseContainer.innerHTML = `<div class="text-slate-500 col-span-2">No farm expenses logged yet.</div>`;
      } else {
        fam.agriExpenseSubcategories.forEach(s => {
          expenseContainer.innerHTML += `
            <div class="bg-slate-900/60 border border-slate-700/60 rounded-xl p-2.5 flex justify-between items-center">
              <div>
                <div class="font-semibold text-slate-200">${s.sub_category || 'General Farm'}</div>
                <div class="text-[10px] text-slate-400">${s.count} transactions</div>
              </div>
              <div class="font-bold text-amber-400">${formatCurrency(s.total)}</div>
            </div>
          `;
        });
      }
    }

    // Crop Sales Subcategory list
    const incomeContainer = document.getElementById('hubAgriIncomeList');
    if (incomeContainer) {
      incomeContainer.innerHTML = '';
      if (!fam.agriIncomeSubcategories || fam.agriIncomeSubcategories.length === 0) {
        incomeContainer.innerHTML = `<div class="text-slate-500 col-span-2">No crop sales logged yet.</div>`;
      } else {
        fam.agriIncomeSubcategories.forEach(s => {
          incomeContainer.innerHTML += `
            <div class="bg-slate-900/60 border border-slate-700/60 rounded-xl p-2.5 flex justify-between items-center">
              <div>
                <div class="font-semibold text-slate-200">${s.sub_category || 'Crop Sale'}</div>
                <div class="text-[10px] text-slate-400">${s.count} harvest sales</div>
              </div>
              <div class="font-bold text-emerald-400">${formatCurrency(s.total)}</div>
            </div>
          `;
        });
      }
    }

    // Health list
    const healthContainer = document.getElementById('hubHealthList');
    if (healthContainer) {
      healthContainer.innerHTML = '';
      if (!fam.healthExpenseSubcategories || fam.healthExpenseSubcategories.length === 0) {
        healthContainer.innerHTML = `<div class="text-slate-500">No medical expenses logged yet.</div>`;
      } else {
        fam.healthExpenseSubcategories.forEach(s => {
          healthContainer.innerHTML += `
            <div class="bg-slate-900/60 border border-slate-700/60 rounded-xl p-2.5 flex justify-between items-center">
              <span class="font-semibold text-slate-200">${s.sub_category || 'Doctor / Meds'} (${s.count})</span>
              <span class="font-bold text-rose-400">${formatCurrency(s.total)}</span>
            </div>
          `;
        });
      }
    }

    // Bank Deposits Total
    const hubBankTotal = document.getElementById('hubBankTotal');
    if (hubBankTotal) hubBankTotal.textContent = formatCurrency(fam.bankDepositTotal || 0);

    // Handover Table
    const transfersTable = document.getElementById('transfersTableBody');
    if (transfersTable) {
      transfersTable.innerHTML = '';
      if (!fam.activeTransfers || fam.activeTransfers.length === 0) {
        transfersTable.innerHTML = `<tr><td colspan="9" class="text-center py-6 text-slate-500">No fund handovers logged yet. Click "+ Hand Over Funds" to record.</td></tr>`;
      } else {
        fam.activeTransfers.forEach(t => {
          const statusBadge = t.status === 'ACTIVE'
            ? `<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px]">ACTIVE</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">SETTLED</span>`;

          transfersTable.innerHTML += `
            <tr class="hover:bg-slate-700/30 transition">
              <td class="py-2.5 px-3 text-slate-400">${formatDate(t.created_at)}</td>
              <td class="py-2.5 px-3 font-semibold text-white">${t.from_member}</td>
              <td class="py-2.5 px-3 font-semibold text-indigo-400">${t.to_member}</td>
              <td class="py-2.5 px-3 text-slate-300">${t.purpose || 'Works'}</td>
              <td class="py-2.5 px-3 font-bold text-white">${formatCurrency(t.amount)}</td>
              <td class="py-2.5 px-3 text-amber-400 font-semibold">${formatCurrency(t.spent_on_family)}</td>
              <td class="py-2.5 px-3 text-slate-400 font-semibold">${formatCurrency(t.spent_on_personal)}</td>
              <td class="py-2.5 px-3 font-extrabold text-emerald-400">${formatCurrency(t.remaining_balance)}</td>
              <td class="py-2.5 px-3">${statusBadge}</td>
            </tr>
          `;
        });
      }
    }

    // Family Members Grid
    await loadFamilyMembersRoster();

  } catch (err) {
    console.error('Failed to load family hub:', err);
  }
}

// Load Family Members Roster
async function loadFamilyMembersRoster() {
  const container = document.getElementById('familyMembersGrid');
  if (!container) return;

  try {
    const res = await fetch('/api/family/members');
    const json = await res.json();
    if (!json.success) return;

    container.innerHTML = '';
    json.data.forEach(m => {
      let roleIcon = '👤';
      if (m.role.includes('Father')) roleIcon = '👨';
      if (m.role.includes('Student')) roleIcon = '🎓';
      if (m.role.includes('Grandfather')) roleIcon = '👴';
      if (m.role.includes('Mother')) roleIcon = '👩';

      container.innerHTML += `
        <div class="bg-slate-900/70 border border-slate-700/70 rounded-xl p-3.5 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xl">${roleIcon}</span>
            <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">${m.role}</span>
          </div>
          <div>
            <div class="font-bold text-white text-sm">${m.name}</div>
            <div class="text-[11px] text-slate-400">${m.phone ? `+${m.phone}` : 'No phone linked yet'}</div>
          </div>
          <div class="text-[10px] text-slate-500 border-t border-slate-800 pt-1.5">${m.notes || 'Family member'}</div>
        </div>
      `;
    });
  } catch (err) {
    console.error('Failed to load members roster:', err);
  }
}

// Load Transactions Table
async function loadTransactions() {
  const type = document.getElementById('filterType')?.value || '';
  const category = document.getElementById('filterCategory')?.value || '';
  const member_name = document.getElementById('filterMember')?.value || '';
  const search = document.getElementById('searchInput')?.value || '';

  const params = new URLSearchParams();
  if (type) params.append('type', type);
  if (category) params.append('category', category);
  if (member_name) params.append('member_name', member_name);
  if (search) params.append('search', search);
  params.append('limit', 100);

  try {
    const res = await fetch(`/api/transactions?${params.toString()}`);
    const json = await res.json();
    if (!json.success) return;

    const tbody = document.getElementById('txTableBody');
    const emptyState = document.getElementById('txEmptyState');
    tbody.innerHTML = '';

    if (json.data.length === 0) {
      emptyState.classList.remove('hidden');
      return;
    }
    emptyState.classList.add('hidden');

    json.data.forEach(t => {
      const isIncome = t.type === 'INCOME';
      const amountClass = isIncome ? 'text-emerald-400 font-bold' : 'text-slate-100 font-bold';
      const amountPrefix = isIncome ? '+' : '-';
      const typeBadge = isIncome
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold text-[10px]">Income</span>`
        : `<span class="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 font-semibold text-[10px]">Expense</span>`;

      let memberBadge = `<span class="px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 font-semibold text-[10px]">${t.member_name || 'Shiva'}</span>`;
      if ((t.member_name || '').toLowerCase().includes('father')) {
        memberBadge = `<span class="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 font-semibold text-[10px]">👨 Father</span>`;
      } else if ((t.member_name || '').toLowerCase().includes('shiva')) {
        memberBadge = `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold text-[10px]">👤 Shiva</span>`;
      }

      tbody.innerHTML += `
        <tr class="hover:bg-slate-700/30 transition">
          <td class="py-3 px-4 text-slate-400">${formatDate(t.created_at)}</td>
          <td class="py-3 px-4">${memberBadge}</td>
          <td class="py-3 px-4">${typeBadge}</td>
          <td class="py-3 px-4 ${amountClass}">${amountPrefix}${formatCurrency(t.amount)}</td>
          <td class="py-3 px-4 font-medium text-slate-200">${t.category}</td>
          <td class="py-3 px-4 text-amber-300 font-medium">${t.sub_category || '-'}</td>
          <td class="py-3 px-4 text-slate-300">${t.remarks || t.description || '-'}</td>
          <td class="py-3 px-4 text-slate-500 text-[11px]">${t.source}</td>
          <td class="py-3 px-4 text-right">
            <button onclick="deleteTransaction(${t.id})" class="text-slate-500 hover:text-rose-400 transition p-1" title="Delete">🗑️</button>
          </td>
        </tr>
      `;
    });
  } catch (err) {
    console.error('Failed to load transactions:', err);
  }
}

function onSearchInput(e) {
  if (searchTimeout) clearTimeout(searchTimeout);
  searchTimeout = setTimeout(loadTransactions, 300);
}

async function deleteTransaction(id) {
  if (!confirm('Are you sure you want to delete this transaction?')) return;
  try {
    const res = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      await loadStats();
      await loadTransactions();
      await loadFamilyHub();
    }
  } catch (err) {
    console.error('Delete error:', err);
  }
}

async function clearAllTransactions() {
  if (!confirm('⚠️ Are you sure you want to delete ALL transactions, dues, and family handovers?')) return;
  try {
    const res = await fetch('/api/transactions/clear-all', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      await loadStats();
      await loadTransactions();
      await loadFamilyHub();
      alert('All transactions cleared successfully.');
    }
  } catch (err) {
    console.error('Clear all error:', err);
  }
}

// Multi-Session WhatsApp Manager
function selectSession(sessionId) {
  activeSessionId = sessionId;
  document.getElementById('sessBtn-shiva')?.classList.remove('bg-emerald-600', 'text-white');
  document.getElementById('sessBtn-shiva')?.classList.add('bg-slate-700', 'text-slate-300');
  document.getElementById('sessBtn-father')?.classList.remove('bg-emerald-600', 'text-white');
  document.getElementById('sessBtn-father')?.classList.add('bg-slate-700', 'text-slate-300');

  const btn = document.getElementById(`sessBtn-${sessionId}`);
  if (btn) {
    btn.classList.remove('bg-slate-700', 'text-slate-300');
    btn.classList.add('bg-emerald-600', 'text-white');
  }

  const label = document.getElementById('currentSessionLabel');
  if (label) {
    label.textContent = sessionId === 'father' ? 'Father / Daddy (Agriculture & Family)' : 'Shiva (Student Bot)';
  }

  pollWhatsAppSessions();
}

async function pollWhatsAppSessions() {
  try {
    const res = await fetch('/api/whatsapp/sessions');
    const json = await res.json();
    if (!json.success) return;

    const sessions = json.data;
    const current = sessions.find(s => s.id === activeSessionId) || sessions[0];
    if (!current) return;

    const qrLoading = document.getElementById('qrLoading');
    const qrCard = document.getElementById('qrCard');
    const qrConnected = document.getElementById('qrConnected');
    const qrImage = document.getElementById('qrImage');
    const waConnectedUser = document.getElementById('waConnectedUser');
    const waStatusDot = document.getElementById('waStatusDot');
    const waStatusText = document.getElementById('waStatusText');

    if (current.status === 'connected') {
      qrLoading.classList.add('hidden');
      qrCard.classList.add('hidden');
      qrConnected.classList.remove('hidden');
      if (waConnectedUser) {
        waConnectedUser.textContent = current.user?.id ? `Paired: ${current.user.id}` : 'Paired & Listening 24/7';
      }
      if (waStatusDot) waStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400';
      if (waStatusText) waStatusText.textContent = `${current.name}: Connected`;
    } else if (current.hasQR && current.qrDataURL) {
      qrLoading.classList.add('hidden');
      qrConnected.classList.add('hidden');
      qrCard.classList.remove('hidden');
      qrImage.src = current.qrDataURL;
      if (waStatusDot) waStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse';
      if (waStatusText) waStatusText.textContent = `${current.name}: Scan QR`;
    } else {
      qrCard.classList.add('hidden');
      qrConnected.classList.add('hidden');
      qrLoading.classList.remove('hidden');
      if (waStatusDot) waStatusDot.className = 'w-2.5 h-2.5 rounded-full bg-slate-500';
      if (waStatusText) waStatusText.textContent = 'Connecting...';
    }
  } catch (err) {
    console.error('Session poll error:', err);
  }
}

function startWhatsAppStatusPolling() {
  pollWhatsAppSessions();
  setInterval(pollWhatsAppSessions, 4000);
}

async function resetCurrentSession() {
  try {
    const res = await fetch(`/api/whatsapp/sessions/${activeSessionId}/reset`, { method: 'POST' });
    const json = await res.json();
    alert(json.message || 'Session reset requested. Fresh QR generating...');
    pollWhatsAppSessions();
  } catch (err) {
    console.error('Reset error:', err);
  }
}

// Friends Udhar
async function loadFriendDues() {
  try {
    const res = await fetch('/api/dues');
    const json = await res.json();
    if (!json.success) return;

    const summary = json.summary;
    document.getElementById('hubFriendLent').textContent = formatCurrency(summary.totalLentPending);
    document.getElementById('hubFriendBorrowed').textContent = formatCurrency(summary.totalBorrowedPending);
    document.getElementById('hubFriendNet').textContent = formatCurrency(summary.netFriendBalance);

    const tbody = document.getElementById('duesTableBody');
    tbody.innerHTML = '';
    if (json.data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-slate-500">No friend dues logged yet.</td></tr>`;
      return;
    }

    json.data.forEach(d => {
      const isLent = d.type === 'LENT';
      const typeBadge = isLent
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-bold text-[10px]">LENT</span>`
        : `<span class="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 font-bold text-[10px]">BORROWED</span>`;

      const actionBtn = d.status === 'PENDING'
        ? `<button onclick="settleFriendDue(${d.id})" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px]">Mark Settled</button>`
        : `<span class="text-slate-500">Settled</span>`;

      tbody.innerHTML += `
        <tr class="hover:bg-slate-700/30">
          <td class="py-2.5 px-3 font-semibold text-white">${d.friend_name}</td>
          <td class="py-2.5 px-3">${typeBadge}</td>
          <td class="py-2.5 px-3 font-bold text-slate-200">${formatCurrency(d.amount)}</td>
          <td class="py-2.5 px-3 text-slate-400">${d.reason || '-'}</td>
          <td class="py-2.5 px-3 font-semibold ${d.status === 'PENDING' ? 'text-amber-400' : 'text-slate-500'}">${d.status}</td>
          <td class="py-2.5 px-3 text-right">${actionBtn}</td>
        </tr>
      `;
    });
  } catch (err) {
    console.error('Load dues error:', err);
  }
}

async function submitFriendDue(e) {
  e.preventDefault();
  const friend_name = document.getElementById('dueFriendName').value;
  const type = document.querySelector('input[name="dueType"]:checked').value;
  const amount = document.getElementById('dueAmount').value;
  const reason = document.getElementById('dueReason').value;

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
      loadFriendDues();
      loadTransactions();
      loadStats();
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
      loadFriendDues();
      loadTransactions();
      loadStats();
    }
  } catch (err) {
    console.error('Settle error:', err);
  }
}

// Trading Portfolio
async function loadTrading() {
  try {
    const res = await fetch('/api/trading');
    const json = await res.json();
    if (!json.success) return;

    const t = json.data;
    document.getElementById('tStatInvested').textContent = formatCurrency(t.totalInvested);
    document.getElementById('tStatProfits').textContent = `+${formatCurrency(t.totalProfits)}`;
    document.getElementById('tStatCapital').textContent = formatCurrency(t.netTradingCapital);
    document.getElementById('tStatMonth').textContent = formatCurrency(t.investedThisMonth);
  } catch (err) {
    console.error('Trading load error:', err);
  }
}

// Dad & Family Report
async function loadDadReport() {
  try {
    const res = await fetch('/api/reports/dad');
    const json = await res.json();
    if (!json.success) return;

    const r = json.data;
    let text = `📋 FAMILY ACCOUNTABILITY REPORT (${r.monthName})\n\n`;
    text += `👨‍👦 Received from Father: ${formatCurrency(r.fatherThisMonth)}\n`;
    text += `👴 Received from Grandfather: ${formatCurrency(r.grandFatherThisMonth)}\n`;
    text += `💸 Total Spent This Month: ${formatCurrency(r.spentThisMonth)}\n`;
    text += `💳 Current Balance Remaining: ${formatCurrency(r.currentBalance)}\n\n`;
    text += `📂 Spending Breakdown:\n`;

    if (r.categories && r.categories.length > 0) {
      r.categories.forEach(c => {
        text += `• ${c.category}: ${formatCurrency(c.total)} (${c.count} items)\n`;
      });
    } else {
      text += `• No expenses logged this month yet.\n`;
    }

    currentDadReportText = text;
    document.getElementById('dadReportContent').textContent = text;
  } catch (err) {
    console.error('Dad report error:', err);
  }
}

function copyDadReport() {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(currentDadReportText).then(() => {
      alert('Dad Report copied to clipboard! You can paste it directly in WhatsApp.');
    });
  }
}

// Web Simulator
async function sendSimulatedMessage(e) {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message) return;

  const chatMessages = document.getElementById('chatMessages');

  // Add User Message Bubble
  chatMessages.innerHTML += `
    <div class="flex justify-end">
      <div class="bg-emerald-600 text-white p-3 rounded-2xl rounded-tr-none max-w-[85%] whitespace-pre-line">
        ${message}
      </div>
    </div>
  `;
  input.value = '';
  chatMessages.scrollTop = chatMessages.scrollHeight;

  try {
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, memberName: 'Shiva' })
    });
    const json = await res.json();

    chatMessages.innerHTML += `
      <div class="flex items-start gap-2">
        <div class="bg-slate-800 border border-slate-700 text-slate-200 p-3 rounded-2xl rounded-tl-none max-w-[85%] whitespace-pre-line">
          ${json.reply}
        </div>
      </div>
    `;
    chatMessages.scrollTop = chatMessages.scrollHeight;
    await loadStats();
    await loadTransactions();
    await loadFamilyHub();
  } catch (err) {
    console.error('Simulate error:', err);
  }
}

// Charts
function renderCategoryChart(data) {
  const ctx = document.getElementById('categoryChart')?.getContext('2d');
  if (!ctx) return;

  if (categoryChartInstance) categoryChartInstance.destroy();

  const labels = data.map(d => d.category);
  const values = data.map(d => Number(d.total));

  categoryChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: labels.length > 0 ? labels : ['No Data'],
      datasets: [{
        data: values.length > 0 ? values : [1],
        backgroundColor: [
          '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#64748b'
        ],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { color: '#94a3b8', boxWidth: 12 } }
      }
    }
  });
}

function renderTrendChart(data) {
  const ctx = document.getElementById('trendChart')?.getContext('2d');
  if (!ctx) return;

  if (trendChartInstance) trendChartInstance.destroy();

  const labels = data.map(d => d.date);
  const values = data.map(d => Number(d.total));

  trendChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Daily Spending (₹)',
        data: values,
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.1)',
        fill: true,
        tension: 0.3
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: '#64748b' }, grid: { display: false } },
        y: { ticks: { color: '#64748b' }, grid: { color: '#334155' } }
      },
      plugins: {
        legend: { display: false }
      }
    }
  });
}

function renderMonthlyChart(data) {
  const ctx = document.getElementById('monthlyChart')?.getContext('2d');
  if (!ctx) return;

  if (monthlyChartInstance) monthlyChartInstance.destroy();

  const labels = data.map(d => d.month);
  const income = data.map(d => Number(d.income));
  const expense = data.map(d => Number(d.expense));

  monthlyChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Income (₹)', data: income, backgroundColor: '#10b981', borderRadius: 4 },
        { label: 'Expenses (₹)', data: expense, backgroundColor: '#f43f5e', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: '#64748b' }, grid: { display: false } },
        y: { ticks: { color: '#64748b' }, grid: { color: '#334155' } }
      },
      plugins: {
        legend: { position: 'top', labels: { color: '#94a3b8' } }
      }
    }
  });
}

function exportCSV() {
  window.location.href = '/api/export/csv';
}
