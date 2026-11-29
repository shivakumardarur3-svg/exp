// config.js - Configuration settings for Student Expense, Family Support, Agriculture & Multi-Member Tracker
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
  
  // Categories tailored for family farming, health, student life, investments & internal handovers
  CATEGORIES: {
    INCOME: [
      'Agriculture Income / Crop Sale',
      'Bank Deposit / Savings',
      'Govt Subsidy / PM-Kisan',
      'Father Support / Pocket Money',
      'Grandfather Support / Family Gift',
      'Family Internal Transfer',
      'Trading Profits / Gains',
      'Scholarship / Stipend',
      'Friend / Refund',
      'Other Income'
    ],
    EXPENSE: [
      'Agriculture & Farming',
      'Health & Medical',
      'Family Needs & Kirana',
      'Family Work Handover',
      'College Fees & Exams',
      'Room Rent & Stay',
      'Food & Mess',
      'College Work & Study',
      'Trading & Investments',
      'Travel & Transport',
      'Personal & Utilities',
      'Other Expense'
    ]
  },

  // Detailed Sub-categories for agriculture, medical, and family
  SUBCATEGORIES: {
    'Agriculture & Farming': [
      'Seeds (Beej)',
      'Fertilizers (Urea / DAP / Khata)',
      'Pesticides & Spray (Aushadha / Dawa)',
      'Tractor & Diesel',
      'Farm Labor / Coolie (Kooli)',
      'Borewell & Irrigation',
      'Machinery & Repairs',
      'General Farm Expense'
    ],
    'Agriculture Income / Crop Sale': [
      'Cotton Sale (Hatti)',
      'Paddy / Rice Sale (Bhatta)',
      'Maize / Corn Sale (Jola)',
      'Vegetables & Fruits Mandi',
      'Dairy / Milk Sales',
      'Harvest Mandi Sale',
      'Govt Subsidy / PM-Kisan',
      'General Crop Sale'
    ],
    'Health & Medical': [
      'Doctor Consultation',
      'Medicines & Pharmacy',
      'Hospital & Clinic Bills',
      'Medical Tests & Scans'
    ],
    'Family Needs & Kirana': [
      'Ration & Kirana Groceries',
      'Electricity Bill',
      'LPG Gas Cylinder',
      'Home Utilities & Maintenance'
    ],
    'Bank Deposit / Savings': [
      'Bank Deposit Account',
      'Canara / Gramin / Manappuram',
      'Savings Account Transfer'
    ]
  },

  // Default Family Profiles
  DEFAULT_MEMBERS: [
    { id: 'shiva', name: 'Shiva', role: 'Student', phone: '919108944718' },
    { id: 'father', name: 'Father / Daddy', role: 'Father / Head of Family', phone: '' },
    { id: 'grandfather', name: 'Grandfather', role: 'Grandfather', phone: '' },
    { id: 'mother', name: 'Mother', role: 'Mother', phone: '' }
  ]
};
