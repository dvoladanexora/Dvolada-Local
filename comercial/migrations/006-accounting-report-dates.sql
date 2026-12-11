CREATE INDEX IF NOT EXISTS accounting_expenses_date ON shift_expenses(created);
CREATE INDEX IF NOT EXISTS accounting_consumption_date ON inventory_consumption(used);
CREATE INDEX IF NOT EXISTS accounting_waste_date ON inventory_waste(created);
