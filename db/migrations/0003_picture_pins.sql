-- TBL-173 picture_pins (CTX-038) ← SPEC-056 | terms: none
-- The original drawing, coordinates and author are immutable. A fix has a report and optional repository PR number.
CREATE TABLE picture_pins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  diagram_id INTEGER NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
  drawing_id INTEGER NOT NULL REFERENCES drawings(id) ON DELETE CASCADE,
  x REAL NOT NULL CHECK (x BETWEEN -1000000 AND 1000000),
  y REAL NOT NULL CHECK (y BETWEEN -1000000 AND 1000000),
  screen TEXT CHECK (length(screen) BETWEEN 1 AND 200),
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 2000),
  author TEXT NOT NULL CHECK (author IN ('owner', 'claude')),
  created_at TEXT NOT NULL,
  fix_note TEXT CHECK (length(fix_note) BETWEEN 1 AND 2000),
  fix_pr INTEGER CHECK (fix_pr > 0),
  fixed_at TEXT,
  closed_at TEXT,
  CHECK ((fix_note IS NULL) = (fixed_at IS NULL)),
  CHECK (fix_pr IS NULL OR fixed_at IS NOT NULL),
  CHECK (closed_at IS NULL OR fixed_at IS NOT NULL)
) STRICT;

CREATE INDEX picture_pins_diagram ON picture_pins (diagram_id, (closed_at IS NOT NULL), id DESC);
CREATE INDEX picture_pins_drawing ON picture_pins (drawing_id);

-- Withdraw obsolete owner entries while keeping confirmations and their recording work.
UPDATE todos SET closed_at = created_at, close_reason = 'withdrawn'
WHERE side = 'owner' AND kind = 'confirm' AND closed_at IS NULL
  AND (
    diagram_id IN (SELECT id FROM diagrams WHERE kind NOT IN ('ddd_board', 'mockup'))
    OR (SELECT status FROM drawings WHERE diagram_id = todos.diagram_id ORDER BY id DESC LIMIT 1) IS NOT 'drawn'
  );
