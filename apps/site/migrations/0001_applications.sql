-- Founding school applications (issue 877). created_at is UTC.
CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  school TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  email TEXT NOT NULL,
  students INTEGER NOT NULL,
  plan TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX applications_created_at ON applications (created_at);
