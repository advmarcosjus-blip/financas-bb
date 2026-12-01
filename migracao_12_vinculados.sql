-- Migração 12: números vinculados (recursos, HC, incidentes) no processo de origem
alter table processos add column if not exists numeros_vinculados text[] not null default '{}';
select count(*) from information_schema.columns where table_name='processos' and column_name='numeros_vinculados';
