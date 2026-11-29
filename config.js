// config.js - Configuration settings for Student Expense, Family Support & Trading Tracker
module.exports = {
  PORT: process.env.PORT || 3000,
  CURRENCY_SYMBOL: '₹',
  DB_FILE: 'expenses.db',
  DEFAULT_MONTHLY_BUDGET: 6000,
  
  // Categories tailored for engineering student life, family support, and trading
  CATEGORIES: {
    INCOME: [
      'Father Support / Pocket Money',
      'Grandfather Support / Family Gift',
      'Trading Profits / Gains',
      'Scholarship / Stipend',
      'Friend / Refund',
      'Other Income'
    ],
    EXPENSE: [
      'College Fees & Exams',
      'Room Rent & Stay',
      'Food & Mess',
      'College Work & Study',
      'Trading & Investments',
      'Travel & Transport',
      'Personal & Utilities',
      'Medical & Health',
      'Other Expense'
    ]
  }
};
