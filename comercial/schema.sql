PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS installation(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 3 CHECK(schema_version=3)
);
CREATE TABLE IF NOT EXISTS employees(
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','caja','cocina')),
  verifier TEXT NOT NULL,
  pending INTEGER NOT NULL CHECK(pending IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  expires INTEGER,
  CHECK((pending=1 AND expires IS NOT NULL) OR (pending=0 AND expires IS NULL))
);
CREATE TABLE IF NOT EXISTS sessions(
  digest TEXT PRIMARY KEY,
  employee TEXT NOT NULL REFERENCES employees(id),
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(employee);
CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires);
CREATE TABLE IF NOT EXISTS products(
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 100000000),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS shifts(
  id TEXT PRIMARY KEY,
  opened INTEGER NOT NULL,
  opened_by TEXT NOT NULL REFERENCES employees(id),
  opening INTEGER NOT NULL CHECK(opening>=0),
  closed INTEGER,
  closed_by TEXT REFERENCES employees(id),
  counted INTEGER,
  expected INTEGER,
  closed_cash INTEGER,
  closed_card INTEGER,
  closed_transfer INTEGER,
  closed_expenses INTEGER,
  count_detail TEXT,
  CHECK((closed IS NULL AND closed_by IS NULL AND counted IS NULL AND expected IS NULL AND closed_cash IS NULL AND closed_card IS NULL AND closed_transfer IS NULL AND closed_expenses IS NULL)
      OR (closed IS NOT NULL AND closed_by IS NOT NULL AND counted IS NOT NULL AND expected IS NOT NULL AND closed_cash IS NOT NULL AND closed_card IS NOT NULL AND closed_transfer IS NOT NULL AND closed_expenses IS NOT NULL
          AND expected=opening+closed_cash-closed_expenses AND expected>=0 AND counted>=0))
);
CREATE UNIQUE INDEX IF NOT EXISTS only_one_open_shift ON shifts((1)) WHERE closed IS NULL;
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY,
  shift TEXT NOT NULL REFERENCES shifts(id),
  created INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES employees(id),
  total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 1000000000),
  request_hash TEXT NOT NULL,
  write_nonce TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pendiente','preparando','listo','cobrado','cancelado')),
  changed_by TEXT NOT NULL REFERENCES employees(id),
  changed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_shift_status ON orders(shift,status,created DESC);
CREATE TABLE IF NOT EXISTS order_items(
  order_id TEXT NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 19),
  product_id TEXT NOT NULL REFERENCES products(id),
  label TEXT NOT NULL,
  unit INTEGER NOT NULL CHECK(unit>0),
  qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 99),
  PRIMARY KEY(order_id,position),
  UNIQUE(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS receipts(
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  cashier TEXT NOT NULL REFERENCES employees(id),
  created INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  method TEXT NOT NULL CHECK(method IN ('efectivo','tarjeta','transferencia','mixto')),
  cash_amount INTEGER NOT NULL CHECK(cash_amount>=0),
  card_amount INTEGER NOT NULL CHECK(card_amount>=0),
  transfer_amount INTEGER NOT NULL CHECK(transfer_amount>=0),
  CHECK(amount=cash_amount+card_amount+transfer_amount),
  CHECK((method='efectivo' AND cash_amount=amount)
    OR (method='tarjeta' AND card_amount=amount)
    OR (method='transferencia' AND transfer_amount=amount)
    OR (method='mixto' AND (cash_amount>0)+(card_amount>0)+(transfer_amount>0)>=2))
);
CREATE INDEX IF NOT EXISTS receipts_shift_method ON receipts(shift_id,method);
CREATE TABLE IF NOT EXISTS shift_expenses(
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  employee TEXT NOT NULL REFERENCES employees(id),
  created INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  category TEXT NOT NULL CHECK(category IN ('compra','pago','otro')),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 160)
);
CREATE INDEX IF NOT EXISTS expenses_by_shift ON shift_expenses(shift_id,created DESC);
CREATE TABLE IF NOT EXISTS audit(
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL REFERENCES employees(id),
  kind TEXT NOT NULL,
  subject TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS shift_started AFTER INSERT ON shifts BEGIN
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.opened,new.opened_by,'caja.abierta',new.id);
END;
CREATE TRIGGER IF NOT EXISTS shift_finished AFTER UPDATE OF closed ON shifts WHEN old.closed IS NULL AND new.closed IS NOT NULL BEGIN
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.closed,new.closed_by,'caja.cerrada',new.id);
END;
CREATE TRIGGER IF NOT EXISTS order_entered AFTER INSERT ON orders BEGIN
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.created,new.created_by,'pedido.nuevo',new.id);
END;
CREATE TRIGGER IF NOT EXISTS order_changed AFTER UPDATE OF status ON orders WHEN new.status<>old.status BEGIN
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.changed,new.changed_by,'pedido.'||new.status,new.id);
END;
CREATE TRIGGER IF NOT EXISTS receipt_posted AFTER INSERT ON receipts BEGIN
 UPDATE orders SET status='cobrado',changed_by=new.cashier,changed=new.created WHERE id=new.order_id;
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.created,new.cashier,'cobro.registrado',new.order_id);
END;
CREATE TRIGGER IF NOT EXISTS expense_saved AFTER INSERT ON shift_expenses BEGIN
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.created,new.employee,'caja.egreso',new.id);
END;
CREATE TABLE IF NOT EXISTS restaurant_tables (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, salon TEXT NOT NULL, seats INTEGER NOT NULL CHECK(seats BETWEEN 1 AND 16),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), UNIQUE(salon,label)
);
CREATE TABLE IF NOT EXISTS order_tables (
 order_id TEXT PRIMARY KEY REFERENCES orders(id), table_id TEXT NOT NULL REFERENCES restaurant_tables(id)
);
CREATE INDEX IF NOT EXISTS order_tables_by_table ON order_tables(table_id);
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
