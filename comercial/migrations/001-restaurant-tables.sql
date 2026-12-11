CREATE TABLE IF NOT EXISTS restaurant_tables (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, salon TEXT NOT NULL, seats INTEGER NOT NULL CHECK(seats BETWEEN 1 AND 16),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), UNIQUE(salon,label)
);
CREATE TABLE IF NOT EXISTS order_tables (
 order_id TEXT PRIMARY KEY REFERENCES orders(id), table_id TEXT NOT NULL REFERENCES restaurant_tables(id)
);
CREATE INDEX IF NOT EXISTS order_tables_by_table ON order_tables(table_id);
