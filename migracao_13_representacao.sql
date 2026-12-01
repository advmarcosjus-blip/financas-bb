-- Migração 13: representação de menores, incapazes e pessoas jurídicas
alter table clientes add column if not exists representante_id uuid references clientes on delete set null;
alter table clientes add column if not exists representante_qualidade text;
alter table clientes add column if not exists incapaz boolean not null default false;
select count(*) as colunas from information_schema.columns where table_name='clientes' and column_name in ('representante_id','representante_qualidade','incapaz');
