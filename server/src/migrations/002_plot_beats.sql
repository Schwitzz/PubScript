-- 002_plot_beats.sql — plot beats for the Plot board and Timeline (CHUNK #5).

CREATE TABLE IF NOT EXISTS plot_beats (
  id         TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  act        INTEGER NOT NULL DEFAULT 1,
  type       TEXT NOT NULL DEFAULT 'note',
  beat_order INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'draft',
  chapter_id TEXT,
  entity_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_plot_beats_project ON plot_beats(project_id);
CREATE INDEX IF NOT EXISTS idx_plot_beats_act ON plot_beats(project_id, act, beat_order);
