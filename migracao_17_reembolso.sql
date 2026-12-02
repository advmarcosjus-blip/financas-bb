-- Receita de reembolso criada automaticamente a partir da custa reembolsável
alter table lancamentos add column if not exists reembolso_de uuid references lancamentos(id) on delete set null;
create index if not exists lancamentos_reembolso_idx on lancamentos(reembolso_de);
