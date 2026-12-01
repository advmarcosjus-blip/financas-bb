-- Migração 09: boletos Efí nos lançamentos
alter table lancamentos add column if not exists efi_charge_id bigint;
alter table lancamentos add column if not exists boleto_link text;
alter table lancamentos add column if not exists boleto_pdf text;
alter table lancamentos add column if not exists boleto_linha text;
alter table lancamentos add column if not exists boleto_pix text;
alter table lancamentos add column if not exists boleto_status text;
alter table lancamentos add column if not exists boleto_venc date;
select count(*) as colunas from information_schema.columns where table_name='lancamentos' and column_name like 'boleto%';
