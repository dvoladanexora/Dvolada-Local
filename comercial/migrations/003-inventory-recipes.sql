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
