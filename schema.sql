-- ============================================================
-- Joint Family Agriculture & Multi-Student Expense Tracker
-- MySQL Workbench Database Setup Script
-- ============================================================

-- 1. Create Database
CREATE DATABASE IF NOT EXISTS student_expenses
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE student_expenses;

-- 2. Joint Family Members Registry
-- Dad, Uncle (Dad's Brother), Mother, Shiva, Brother, Sister
CREATE TABLE IF NOT EXISTS family_members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  member_id VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(50) DEFAULT '',
  role VARCHAR(100) DEFAULT 'Member',
  notes VARCHAR(255) DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed default Joint Family members
INSERT INTO family_members (member_id, name, phone, role, notes) VALUES
  ('shiva', 'Shiva', '919108944718', 'Student (Engineering)', 'Engineering Student - College, Mess, Study & Family Works'),
  ('father', 'Father / Dad', '', 'Father / Head of Family', 'Farming, Agriculture Income, Family Head & Allocations'),
  ('uncle', 'Dad\'s Brother / Uncle', '', 'Uncle / Co-Head (Farm & Family)', 'Farming, Agriculture Income & Family Expenses'),
  ('brother', 'Brother', '', 'Student (Brother)', 'Education, College/School, Books & Study Expenses'),
  ('sister', 'Sister', '', 'Student (Sister)', 'Education, College/School, Books & Study Expenses'),
  ('mother', 'Mother', '', 'Mother (Home & Groceries)', 'Home Needs, Kirana & Family Care')
ON DUPLICATE KEY UPDATE 
  name = VALUES(name),
  role = VALUES(role),
  notes = VALUES(notes);

-- 3. Transactions Table (Shared Agriculture, Health, Individual Student Expenses)
CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type ENUM('INCOME', 'EXPENSE') NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  category VARCHAR(150) NOT NULL,
  sub_category VARCHAR(150) DEFAULT '',
  description VARCHAR(500) DEFAULT '',
  remarks VARCHAR(500) DEFAULT '',
  member_name VARCHAR(100) DEFAULT 'Shiva',
  member_phone VARCHAR(50) DEFAULT '',
  given_by VARCHAR(100) DEFAULT '',
  given_to VARCHAR(100) DEFAULT '',
  is_family_work TINYINT(1) DEFAULT 0,
  payment_method VARCHAR(100) DEFAULT 'UPI / Cash',
  source VARCHAR(50) DEFAULT 'WhatsApp',
  raw_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_type (type),
  INDEX idx_created_at (created_at),
  INDEX idx_category (category),
  INDEX idx_sub_category (sub_category),
  INDEX idx_member (member_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Family Money Handovers & Allocations (Dad/Uncle gives money to Shiva, Brother, Sister, Mother)
CREATE TABLE IF NOT EXISTS family_transfers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  from_member VARCHAR(100) NOT NULL,
  to_member VARCHAR(100) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  purpose VARCHAR(255) DEFAULT '',
  spent_on_family DECIMAL(12, 2) DEFAULT 0,
  spent_on_personal DECIMAL(12, 2) DEFAULT 0,
  remaining_balance DECIMAL(12, 2) DEFAULT 0,
  status ENUM('ACTIVE', 'SETTLED') DEFAULT 'ACTIVE',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_from (from_member),
  INDEX idx_to (to_member),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Friends Udhar / Split Tracker
CREATE TABLE IF NOT EXISTS friend_dues (
  id INT AUTO_INCREMENT PRIMARY KEY,
  friend_name VARCHAR(100) NOT NULL,
  type ENUM('LENT', 'BORROWED') NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  reason VARCHAR(255) DEFAULT '',
  status ENUM('PENDING', 'SETTLED') DEFAULT 'PENDING',
  settled_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_friend (friend_name),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. Settings Table
CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(100) PRIMARY KEY,
  `value` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO settings (`key`, `value`) 
VALUES ('monthly_budget', '6000')
ON DUPLICATE KEY UPDATE `value` = `value`;

-- ============================================================
-- Helpful Queries for Joint Family in MySQL Workbench:
-- ============================================================
-- 1. View Separate Student Expenses:
-- SELECT member_name, category, sub_category, SUM(amount) AS total FROM transactions WHERE member_name IN ('Shiva', 'Brother', 'Sister') GROUP BY member_name, category, sub_category;

-- 2. View Father & Uncle Agriculture Expenses vs Crop Income:
-- SELECT type, category, sub_category, SUM(amount) AS total FROM transactions WHERE category LIKE '%Agriculture%' GROUP BY type, category, sub_category;

-- 3. View Money Handed Over by Father/Uncle to Students and Cash in Hand:
-- SELECT from_member, to_member, amount, spent_on_family, spent_on_personal, remaining_balance FROM family_transfers WHERE status = 'ACTIVE';
