-- Idempotent initial schema (run automatically by the application on startup).
CREATE TABLE IF NOT EXISTS quizzes (
  id uuid PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rooms (
  code varchar(6) PRIMARY KEY,
  state jsonb NOT NULL,
  deadline_ms bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rooms_due_idx ON rooms(deadline_ms) WHERE deadline_ms IS NOT NULL;
