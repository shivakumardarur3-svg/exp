// config.js - Configuration settings for Joint Family & Multi-Student Expense Tracker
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
  
  // Joint Family Members (Connected to WhatsApp at the same time on one server)
  FAMILY_MEMBERS: [
    { id: 'shiva', name: 'Shiva', role: 'Student (Engineering)', dir: 'auth_info_baileys', defaultPhone: '919108944718' },
    { id: 'father', name: 'Father / Dad', role: 'Father / Head of Family', dir: 'auth_info_baileys_father', defaultPhone: '' },
    { id: 'uncle', name: 'Dad\'s Brother / Uncle', role: 'Uncle / Co-Head (Farm & Family)', dir: 'auth_info_baileys_uncle', defaultPhone: '' },
    { id: 'brother', name: 'Brother', role: 'Student (Education)', dir: 'auth_info_baileys_brother', defaultPhone: '' },
    { id: 'sister', name: 'Sister', role: 'Student (Education)', dir: 'auth_info_baileys_sister', defaultPhone: '' },
    { id: 'mother', name: 'Mother', role: 'Mother (Home & Groceries)', dir: 'auth_info_baileys_mother', defaultPhone: '' }
  ],

  // Categories tailored for Joint Family Agriculture, Shared Income & Individual Student Education
  CATEGORIES: {
    INCOME: [
      'Agriculture Income / Crop Sale',
      'Bank Deposit / Savings',
      'Govt Subsidy / PM-Kisan',
      'Father / Family Allocation',
      'Family Internal Transfer',
      'Grandfather Support / Family Gift',
      'Trading Profits / Gains',
      'Scholarship / Stipend',
      'Friend / Refund',
      'Other Income'
    ],
    EXPENSE: [
      'Agriculture & Farming',
      'Student Education & Fees',
      'Student Books & Study Material',
      'Student Food & Mess',
      'Student Room & Stay',
      'Health & Medical',
      'Family Needs & Kirana',
      'Family Work Handover',
      'Trading & Investments',
      'Travel & Transport',
      'Personal & Utilities',
      'Other Expense'
    ]
  },

  // Detailed Sub-categories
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
    'Student Education & Fees': [
      'College / School Tuition Fees',
      'Semester & Exam Fees',
      'College Admission / Registration',
      'Tuition / Coaching Fees',
      'Uniform & Lab Coat'
    ],
    'Student Books & Study Material': [
      'Textbooks & Reference Books',
      'Xerox, Printout & Notes',
      'Stationery, Pens & Notebooks',
      'Project & Practical Lab Records'
    ],
    'Student Food & Mess': [
      'Monthly Mess Bill',
      'Canteen Lunch & Snacks',
      'Tea, Chai & Coffee',
      'Hostel Snacks & Biscuits'
    ],
    'Student Room & Stay': [
      'Room Rent',
      'Hostel Fees',
      'PG Rent & Electricity'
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
  }
};
