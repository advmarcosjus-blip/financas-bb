-- Migração 06: usuário com permissão "financeiro.ver" lê (somente leitura) os lançamentos do Escritório; nunca os do Pessoal
create policy membros_ver_fin_escritorio on lancamentos for select
  using (user_id = public.dono_id() and escopo = 'escritorio' and not public.eh_dono() and public.pode('financeiro','ver'));
select count(*) as politicas from pg_policies where tablename = 'lancamentos';
