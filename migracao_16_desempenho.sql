-- Desempenho: as funções das políticas passam a ser avaliadas uma vez por consulta (e não linha a linha)
do $$
declare p record; nq text; nc text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname='public' loop
    nq := p.qual; nc := p.with_check;
    if nq is not null and nq !~ '\(\s*SELECT' then
      nq := regexp_replace(nq, 'auth\.uid\(\)', '(select auth.uid())', 'g');
      nq := regexp_replace(nq, '(public\.)?dono_id\(\)', '(select public.dono_id())', 'g');
      nq := regexp_replace(nq, '(public\.)?eh_dono\(\)', '(select public.eh_dono())', 'g');
      nq := regexp_replace(nq, '(public\.)?pode\(([^()]*)\)', '(select public.pode(\2))', 'g');
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, nq);
    end if;
    if nc is not null and nc !~ '\(\s*SELECT' then
      nc := regexp_replace(nc, 'auth\.uid\(\)', '(select auth.uid())', 'g');
      nc := regexp_replace(nc, '(public\.)?dono_id\(\)', '(select public.dono_id())', 'g');
      nc := regexp_replace(nc, '(public\.)?eh_dono\(\)', '(select public.eh_dono())', 'g');
      nc := regexp_replace(nc, '(public\.)?pode\(([^()]*)\)', '(select public.pode(\2))', 'g');
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, nc);
    end if;
  end loop;
end $$;
-- índices por dono
do $$
declare t text;
begin
  foreach t in array array['lancamentos','clientes','processos','andamentos','eventos','contratos','publicacoes','etiquetas','categorias','contas','favorecidos','modelos'] loop
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name='user_id') then
      execute format('create index if not exists %I on public.%I(user_id)', t||'_user_idx', t);
    end if;
  end loop;
end $$;
select tablename, policyname, left(qual,120) as qual from pg_policies where schemaname='public' order by 1 limit 50;
