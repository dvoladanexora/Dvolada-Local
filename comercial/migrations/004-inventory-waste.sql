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
