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
