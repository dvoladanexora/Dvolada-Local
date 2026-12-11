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
