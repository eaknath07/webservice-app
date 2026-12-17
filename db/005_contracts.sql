ALTER TABLE projects ADD COLUMN contract_cents bigint CHECK(contract_cents>=0);
