// config.js - Configuration settings for Student Expense, Family Support & Trading Tracker
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 3000,
  CURRENCY_SYMBOL: '₹',
  DB_FILE: 'expenses.db',
  DEFAULT_MONTHLY_BUDGET: 6000,
  
  // Database Engine: 'mysql' (Local MySQL Workbench) or 'sqlite'
  DB_TYPE: process.env.DB_TYPE || 'mysql',
  
  // MySQL Workbench / Server settings
  MYSQL: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'student_expenses'
  },
  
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
