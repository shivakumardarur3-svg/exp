// config.js - Configuration settings for Student Expense & Father Support Tracker
module.exports = {
  PORT: process.env.PORT || 3000,
  CURRENCY_SYMBOL: '₹',
  DB_FILE: 'expenses.db',
  
  // Standard categories tailored for engineering student life
  CATEGORIES: {
    INCOME: [
      'Father Support / Pocket Money',
      'Scholarship / Stipend',
      'Friend / Refund',
      'Other Income'
    ],
    EXPENSE: [
      'College Fees & Exams',
      'Room Rent & Stay',
      'Food & Mess',
      'College Work & Study',
      'Travel & Transport',
      'Personal & Utilities',
      'Medical & Health',
      'Other Expense'
    ]
  }
};
