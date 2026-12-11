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
CREATE TABLE IF NOT EXISTS ingredients(
 id TEXT PRIMARY KEY, label TEXT NOT NULL COLLATE NOCASE UNIQUE,
 unit TEXT NOT NULL CHECK(unit IN ('kg','l','unidad')), minimum INTEGER NOT NULL CHECK(minimum BETWEEN 0 AND 100000000)
);
CREATE TABLE IF NOT EXISTS recipes(
 product_id TEXT NOT NULL REFERENCES products(id), ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000), PRIMARY KEY(product_id,ingredient_id)
);
CREATE TABLE IF NOT EXISTS inventory_lots(
 id TEXT PRIMARY KEY, ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100000000),
 remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND quantity),
 expires INTEGER NOT NULL, received INTEGER NOT NULL, received_by TEXT NOT NULL REFERENCES employees(id),
 cost INTEGER NOT NULL CHECK(cost BETWEEN 0 AND 100000000)
);
CREATE INDEX IF NOT EXISTS inventory_lots_fefo ON inventory_lots(ingredient_id,expires,received,id) WHERE remaining>0;
CREATE INDEX IF NOT EXISTS inventory_lots_history ON inventory_lots(ingredient_id,received DESC,id DESC);
CREATE TABLE IF NOT EXISTS inventory_reserved(
 order_id TEXT NOT NULL REFERENCES orders(id), ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
 quantity INTEGER NOT NULL CHECK(quantity>0), PRIMARY KEY(order_id,ingredient_id)
);
CREATE INDEX IF NOT EXISTS inventory_reserved_by_ingredient ON inventory_reserved(ingredient_id,order_id);
CREATE TABLE IF NOT EXISTS inventory_consumption(
 order_id TEXT NOT NULL REFERENCES orders(id), lot_id TEXT NOT NULL REFERENCES inventory_lots(id),
 quantity INTEGER NOT NULL CHECK(quantity>0), cost INTEGER NOT NULL CHECK(cost>=0),
 used INTEGER NOT NULL, used_by TEXT NOT NULL REFERENCES employees(id), PRIMARY KEY(order_id,lot_id)
);
CREATE TRIGGER IF NOT EXISTS inventory_reserve_order_item AFTER INSERT ON order_items
 WHEN EXISTS(SELECT 1 FROM recipes WHERE product_id=new.product_id) BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM recipes r JOIN orders s ON s.id=new.order_id WHERE r.product_id=new.product_id
  AND r.quantity*new.qty+COALESCE((
    SELECT SUM(res.quantity) FROM orders o JOIN inventory_reserved res ON res.order_id=o.id AND res.ingredient_id=r.ingredient_id
    WHERE o.shift=s.shift AND o.status='pendiente'
  ),0)>COALESCE((
    SELECT SUM(l.remaining) FROM inventory_lots l WHERE l.ingredient_id=r.ingredient_id AND l.remaining>0 AND l.expires>=s.created
  ),0)
 ) THEN RAISE(ABORT,'DL_STOCK_RESERVA') END;
 INSERT INTO inventory_reserved(order_id,ingredient_id,quantity)
 SELECT new.order_id,ingredient_id,quantity*new.qty FROM recipes WHERE product_id=new.product_id
 ON CONFLICT(order_id,ingredient_id) DO UPDATE SET quantity=inventory_reserved.quantity+excluded.quantity;
END;
CREATE TRIGGER IF NOT EXISTS inventory_use_on_prepare BEFORE UPDATE OF status ON orders
 WHEN old.status='pendiente' AND new.status='preparando' AND EXISTS(SELECT 1 FROM inventory_reserved WHERE order_id=new.id) BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM inventory_reserved r WHERE r.order_id=new.id AND r.quantity>COALESCE((
   SELECT SUM(remaining) FROM inventory_lots l WHERE l.ingredient_id=r.ingredient_id AND l.remaining>0 AND l.expires>=new.changed
  ),0)
 ) THEN RAISE(ABORT,'DL_STOCK_VENCIDO') END;
 INSERT INTO inventory_consumption(order_id,lot_id,quantity,cost,used,used_by)
 SELECT new.id,id,take,
  (cost*(quantity-remaining+take))/quantity-(cost*(quantity-remaining))/quantity,new.changed,new.changed_by
 FROM (
  SELECT id,quantity,remaining,cost,MIN(remaining,need-COALESCE(used_before,0)) AS take
  FROM (
   SELECT l.id,l.quantity,l.remaining,l.cost,r.quantity AS need,
    SUM(l.remaining) OVER(PARTITION BY l.ingredient_id ORDER BY l.expires,l.received,l.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS used_before
   FROM inventory_reserved r JOIN inventory_lots l ON l.ingredient_id=r.ingredient_id
   WHERE r.order_id=new.id AND l.remaining>0 AND l.expires>=new.changed
  )
 ) WHERE take>0;
 UPDATE inventory_lots SET remaining=remaining-(SELECT quantity FROM inventory_consumption WHERE order_id=new.id AND lot_id=inventory_lots.id)
 WHERE id IN (SELECT lot_id FROM inventory_consumption WHERE order_id=new.id);
END;
CREATE TABLE IF NOT EXISTS recipe_edits(
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL REFERENCES products(id),
 expected TEXT NOT NULL, next TEXT NOT NULL, editor TEXT NOT NULL REFERENCES employees(id), edited INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS inventory_replace_recipe AFTER INSERT ON recipe_edits BEGIN
 SELECT CASE WHEN COALESCE((
  SELECT json_group_array(json_object('ingredient_id',ingredient_id,'quantity',quantity)) FROM (
    SELECT ingredient_id,quantity FROM recipes WHERE product_id=new.product_id ORDER BY ingredient_id
  )
 ),'[]')<>new.expected THEN RAISE(ABORT,'DL_RECIPE_REVISION') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM json_each(new.next) v LEFT JOIN ingredients i ON i.id=json_extract(v.value,'$.ingredient_id') WHERE i.id IS NULL
 ) THEN RAISE(ABORT,'DL_RECIPE_INGREDIENT') END;
 DELETE FROM recipes WHERE product_id=new.product_id;
 INSERT INTO recipes(product_id,ingredient_id,quantity)
 SELECT new.product_id,json_extract(value,'$.ingredient_id'),json_extract(value,'$.quantity') FROM json_each(new.next);
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.edited,new.editor,'inventario.receta',new.product_id);
END;
CREATE TABLE IF NOT EXISTS inventory_waste(
 id TEXT PRIMARY KEY, lot_id TEXT NOT NULL REFERENCES inventory_lots(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100000000), cost INTEGER NOT NULL CHECK(cost>=0),
 reason TEXT NOT NULL CHECK(reason IN ('vencido','danado','derrame','otro')),
 note TEXT NOT NULL CHECK(length(note) BETWEEN 5 AND 160),
 created INTEGER NOT NULL, created_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE INDEX IF NOT EXISTS inventory_waste_by_lot ON inventory_waste(lot_id,created DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS inventory_register_waste AFTER INSERT ON inventory_waste BEGIN
 UPDATE inventory_lots SET remaining=remaining-new.quantity WHERE id=new.lot_id;
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.created,new.created_by,'inventario.merma',new.id);
END;
CREATE TABLE IF NOT EXISTS order_payments (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), shift_id TEXT NOT NULL REFERENCES shifts(id),
 cashier TEXT NOT NULL REFERENCES employees(id), created INTEGER NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),
 method TEXT NOT NULL CHECK(method IN ('efectivo','tarjeta','transferencia','mixto')),
 cash_amount INTEGER NOT NULL CHECK(cash_amount>=0),
 card_amount INTEGER NOT NULL CHECK(card_amount>=0),
 transfer_amount INTEGER NOT NULL CHECK(transfer_amount>=0),
 balance_before INTEGER NOT NULL CHECK(balance_before>=amount),
 balance_after INTEGER NOT NULL CHECK(balance_after=balance_before-amount),
 CHECK(amount=cash_amount+card_amount+transfer_amount),
 CHECK((method='efectivo' AND cash_amount=amount)
    OR (method='tarjeta' AND card_amount=amount)
    OR (method='transferencia' AND transfer_amount=amount)
    OR (method='mixto' AND (cash_amount>0)+(card_amount>0)+(transfer_amount>0)>=2))
);
CREATE INDEX IF NOT EXISTS order_payments_by_order ON order_payments(order_id);
CREATE INDEX IF NOT EXISTS order_payments_by_shift ON order_payments(shift_id);
CREATE INDEX IF NOT EXISTS order_payments_recent ON order_payments(created DESC,id DESC);
CREATE INDEX IF NOT EXISTS order_payments_recent_by_cashier ON order_payments(cashier,created DESC,id DESC);
CREATE INDEX IF NOT EXISTS receipts_recent ON receipts(created DESC,id DESC);
CREATE INDEX IF NOT EXISTS receipts_recent_by_cashier ON receipts(cashier,created DESC,id DESC);
CREATE VIEW IF NOT EXISTS all_order_receipts AS
 SELECT id,order_id,shift_id,cashier,created,amount,method,cash_amount,card_amount,transfer_amount,amount AS balance_before,0 AS balance_after FROM receipts
 UNION ALL
 SELECT id,order_id,shift_id,cashier,created,amount,method,cash_amount,card_amount,transfer_amount,balance_before,balance_after FROM order_payments;
CREATE TRIGGER IF NOT EXISTS order_payment_posted AFTER INSERT ON order_payments BEGIN
 UPDATE orders SET status='cobrado',changed_by=new.cashier,changed=new.created
 WHERE id=new.order_id AND status='listo' AND new.balance_after=0;
 INSERT INTO audit(at,actor,kind,subject)
 VALUES(new.created,new.cashier,CASE WHEN new.balance_after=0 THEN 'cobro.registrado' ELSE 'cobro.parcial' END,new.id);
END;
CREATE INDEX IF NOT EXISTS accounting_expenses_date ON shift_expenses(created);
CREATE INDEX IF NOT EXISTS accounting_consumption_date ON inventory_consumption(used);
CREATE INDEX IF NOT EXISTS accounting_waste_date ON inventory_waste(created);
CREATE TABLE IF NOT EXISTS ingredient_packs(
 ingredient_id TEXT PRIMARY KEY REFERENCES ingredients(id),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
 measure TEXT NOT NULL CHECK(measure IN ('unidad','lb','kg','l')),
 content INTEGER NOT NULL CHECK(typeof(content)='integer' AND content BETWEEN 1 AND 100000000),
 price INTEGER NOT NULL CHECK(typeof(price)='integer' AND price BETWEEN 1 AND 100000000),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 2147483647)
);
CREATE TABLE IF NOT EXISTS purchase_receipts(
 id TEXT PRIMARY KEY,
 ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
 label TEXT NOT NULL,
 measure TEXT NOT NULL,
 content INTEGER NOT NULL,
 price INTEGER NOT NULL,
 revision INTEGER NOT NULL,
 count INTEGER NOT NULL CHECK(typeof(count)='integer' AND count BETWEEN 1 AND 10000),
 total INTEGER NOT NULL CHECK(typeof(total)='integer' AND total BETWEEN 0 AND 100000000),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 100000000),
 expires INTEGER NOT NULL,
 created INTEGER NOT NULL,
 employee TEXT NOT NULL REFERENCES employees(id)
);
CREATE INDEX IF NOT EXISTS purchase_receipts_recent ON purchase_receipts(created DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS purchase_receipt_to_inventory AFTER INSERT ON purchase_receipts BEGIN
 INSERT INTO inventory_lots(id,ingredient_id,quantity,remaining,expires,received,received_by,cost)
 VALUES(new.id,new.ingredient_id,new.quantity,new.quantity,new.expires,new.created,new.employee,new.total);
 INSERT INTO audit(at,actor,kind,subject) VALUES(new.created,new.employee,'compra.registrada',new.id);
END;
