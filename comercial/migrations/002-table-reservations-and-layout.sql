CREATE TABLE IF NOT EXISTS table_reservations(
 id TEXT PRIMARY KEY, table_id TEXT NOT NULL REFERENCES restaurant_tables(id),
 label TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts AND ends-starts<=28800),
 people INTEGER NOT NULL CHECK(people BETWEEN 1 AND 16),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','cancelled','attended')),
 created_by TEXT NOT NULL REFERENCES employees(id), created INTEGER NOT NULL,
 closed_by TEXT REFERENCES employees(id), closed INTEGER
);
CREATE INDEX IF NOT EXISTS table_reservations_live_lookup ON table_reservations(table_id,starts,ends) WHERE state='pending';
CREATE INDEX IF NOT EXISTS table_reservations_active_lookup ON table_reservations(starts,ends) WHERE state='pending';
CREATE TABLE IF NOT EXISTS restaurant_salon_layout(
 salon TEXT PRIMARY KEY, png TEXT, version INTEGER NOT NULL CHECK(version>0)
);
CREATE TABLE IF NOT EXISTS restaurant_table_positions(
 table_id TEXT PRIMARY KEY REFERENCES restaurant_tables(id),
 x INTEGER NOT NULL CHECK(x BETWEEN 8 AND 92), y INTEGER NOT NULL CHECK(y BETWEEN 8 AND 92),
 version INTEGER NOT NULL CHECK(version>0)
);
