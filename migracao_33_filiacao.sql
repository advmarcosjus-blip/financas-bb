-- Migração 33: filiação e naturalidade do cliente
alter table public.clientes add column if not exists naturalidade text;
alter table public.clientes add column if not exists nome_mae text;
alter table public.clientes add column if not exists nome_pai text;
