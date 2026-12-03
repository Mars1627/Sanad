-- Break-glass and audit (owner: Marwan). SAD Table 8: audit_record (insert-only, hash chain).
-- Feature 2 adds its tables and the insert-only role in a new file, 0002_....sql.
CREATE SCHEMA IF NOT EXISTS audit;
