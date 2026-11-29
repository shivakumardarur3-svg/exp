-- ============================================================
-- Student Daily Expense, Family Support, Trading & Udhar Tracker
-- MySQL Workbench Database Setup Script
-- ============================================================

-- 1. Create Database
CREATE DATABASE IF NOT EXISTS student_expenses
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE student_expenses;

-- 2. Transactions Table (Expenses, Family Income, Trading)
CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type ENUM('INCOME', 'EXPENSE') NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  category VARCHAR(150) NOT NULL,
  description VARCHAR(500) DEFAULT '',
  payment_method VARCHAR(100) DEFAULT 'UPI / Cash',
  source VARCHAR(50) DEFAULT 'WhatsApp',
  raw_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_type (type),
  INDEX idx_created_at (created_at),
  INDEX idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Friends Udhar / Split / Borrowed & Lent Tracker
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

-- 4. Settings Table (Monthly budget, Safe daily spend targets)
CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(100) PRIMARY KEY,
  `value` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Default budget setting
INSERT INTO settings (`key`, `value`) 
VALUES ('monthly_budget', '6000')
ON DUPLICATE KEY UPDATE `value` = `value`;

-- ============================================================
-- Helpful Queries to Run in MySQL Workbench:
-- ============================================================
-- SELECT * FROM transactions ORDER BY created_at DESC;
-- SELECT * FROM friend_dues WHERE status = 'PENDING';
-- SELECT category, SUM(amount) AS total FROM transactions WHERE type = 'EXPENSE' GROUP BY category;
