-- Migração 32: telefones adicionais do cliente (além do principal), com descrição opcional
alter table public.clientes add column if not exists telefones_extra jsonb not null default '[]';
