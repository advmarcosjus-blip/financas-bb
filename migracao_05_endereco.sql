-- Migração 05: endereço do cliente em campos separados
alter table clientes add column if not exists cep text;
alter table clientes add column if not exists tipo_logradouro text;
alter table clientes add column if not exists logradouro text;
alter table clientes add column if not exists numero text;
alter table clientes add column if not exists complemento text;
alter table clientes add column if not exists bairro text;
alter table clientes add column if not exists uf text;
select count(*) as colunas from information_schema.columns where table_name='clientes' and column_name in ('cep','tipo_logradouro','logradouro','numero','complemento','bairro','uf');
