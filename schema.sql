-- AI-Driven Learning Path Reconciliation System Schema (MySQL 8.0+)
-- Database Initialization Script

CREATE DATABASE IF NOT EXISTS ascend_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE ascend_db;

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    userId VARCHAR(64) PRIMARY KEY,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. Learning Paths Table (Stateful Reconstructed Profile)
CREATE TABLE IF NOT EXISTS learning_paths (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    skillId VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'not_started',
    version INT NOT NULL DEFAULT 1,
    lastUpdated DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT uix_user_skill UNIQUE (userId, skillId),
    FOREIGN KEY (userId) REFERENCES users(userId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Events Ingestion Table
CREATE TABLE IF NOT EXISTS events (
    eventId VARCHAR(64) PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    activityType VARCHAR(32) NOT NULL,
    timestamp DATETIME NOT NULL,
    skillId VARCHAR(64) NOT NULL,
    confidenceScore FLOAT NOT NULL,
    progressStatus VARCHAR(32) NOT NULL,
    sourceId VARCHAR(64) NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    processedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    conflictId VARCHAR(64) NULL,
    INDEX idx_user_skill (userId, skillId),
    INDEX idx_fingerprint (fingerprint),
    INDEX idx_timestamp (timestamp),
    FOREIGN KEY (userId) REFERENCES users(userId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Conflicts Table
CREATE TABLE IF NOT EXISTS conflicts (
    conflictId VARCHAR(64) PRIMARY KEY,
    eventA JSON NOT NULL,
    eventB JSON NULL,
    resolution TEXT NOT NULL,
    conflictType VARCHAR(64) NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Deterministic Audit Logs Table
CREATE TABLE IF NOT EXISTS audit_logs (
    logId VARCHAR(64) PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    skillId VARCHAR(64) NOT NULL,
    decisionType VARCHAR(64) NOT NULL,
    inputEvent JSON NOT NULL,
    resolutionRule TEXT NOT NULL,
    beforeState JSON NULL,
    afterState JSON NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_user (userId),
    INDEX idx_audit_skill (skillId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. Skill Prerequisites DAG Table
CREATE TABLE IF NOT EXISTS skill_prerequisites (
    id INT AUTO_INCREMENT PRIMARY KEY,
    skillId VARCHAR(64) NOT NULL,
    prerequisiteId VARCHAR(64) NULL,
    skillName VARCHAR(128) NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'General',
    INDEX idx_skill (skillId),
    INDEX idx_prereq (prerequisiteId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Initial Seed Data: Curriculum Graph
INSERT IGNORE INTO skill_prerequisites (skillId, prerequisiteId, skillName, category) VALUES
('MATH_01', NULL, 'Basic Arithmetic', 'Mathematics'),
('MATH_02', 'MATH_01', 'Basic Algebra', 'Mathematics'),
('MATH_03', 'MATH_02', 'Advanced Algebra', 'Mathematics'),
('MATH_04', 'MATH_03', 'Calculus & Optimization', 'Mathematics'),
('CS_01', NULL, 'Python Fundamentals', 'Computer Science'),
('CS_02', 'CS_01', 'Data Structures', 'Computer Science'),
('CS_03', 'CS_02', 'Algorithms & Complexity', 'Computer Science'),
('AI_01', 'MATH_03', 'Linear Algebra for ML', 'AI & Data Science'),
('AI_02', 'CS_02', 'Machine Learning Foundations', 'AI & Data Science'),
('AI_03', 'AI_02', 'Deep Learning & NLP', 'AI & Data Science');
