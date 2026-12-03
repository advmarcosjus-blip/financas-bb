-- Migração 35: UF da naturalidade
alter table public.clientes add column if not exists naturalidade_uf text;
