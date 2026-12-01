-- Migração 02: guarda o valor previsto quando a baixa é feita por valor diferente
alter table lancamentos add column if not exists valor_original numeric(14,2);
