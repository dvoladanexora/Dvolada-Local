PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS installation(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL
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
  expected INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS only_one_open_shift ON shifts((1)) WHERE closed IS NULL;
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY,
  shift TEXT NOT NULL REFERENCES shifts(id),
  created INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES employees(id),
  product TEXT NOT NULL REFERENCES products(id),
  label TEXT NOT NULL,
  unit INTEGER NOT NULL CHECK(unit>0),
  qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 99),
  destination TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pendiente','preparando','listo','cobrado','cancelado')),
  changed_by TEXT NOT NULL REFERENCES employees(id),
  changed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_shift_status ON orders(shift,status,created DESC);
CREATE TABLE IF NOT EXISTS receipts(
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  cashier TEXT NOT NULL REFERENCES employees(id),
  created INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  method TEXT NOT NULL CHECK(method IN ('efectivo','tarjeta','transferencia'))
);
CREATE INDEX IF NOT EXISTS receipts_shift_method ON receipts(shift_id,method);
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
