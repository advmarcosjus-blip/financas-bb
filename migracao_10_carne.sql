-- Migração 10: carnê Efí
alter table lancamentos add column if not exists efi_carnet_id bigint;
alter table lancamentos add column if not exists boleto_parcela int;
alter table lancamentos add column if not exists boleto_carne_pdf text;
select count(*) as colunas from information_schema.columns where table_name='lancamentos' and column_name in ('efi_carnet_id','boleto_parcela','boleto_carne_pdf');
