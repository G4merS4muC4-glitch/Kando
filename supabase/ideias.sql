-- Mapa de Ideias (banco de ideias de conteudo) do Kando.
-- Cole e rode no Supabase: SQL Editor > New query > Run. Pode rodar mais de uma vez.
--
-- DEPENDENCIA: organizacoes ja migradas (supabase/organizacoes.sql e
-- supabase/migracao-organizacoes.sql): usa a coluna boards.org_id e a funcao
-- public.eh_membro.
--
-- Modelo: as ideias de cada organizacao ficam num documento JSON, numa linha
-- propria da tabela boards (igual a `apontamentos:<org>`), para nao inchar o
-- quadro principal:
--   ideias:<org>  ->  { "ideias": [...], "ligacoes": [...], "temas": [...] }
--
-- O app e o MCP gravam com "le, altera, grava se ninguem mexeu": o update so
-- vale se atualizado_em ainda for o que foi lido. Assim a IA e a pessoa mexem
-- no mesmo documento sem uma apagar o que a outra acabou de escrever.

begin;

-- 1) A linha de ideias de cada organizacao que ja existe (vazia). As proximas
--    organizacoes ganham a linha sozinhas, na primeira ideia criada.
insert into public.boards (id, dados, cliente_id, org_id, atualizado_em)
select
  'ideias:' || o.id,
  '{"ideias":[],"ligacoes":[],"temas":[]}'::jsonb,
  'migracao',
  o.id,
  now()
from public.organizations o
on conflict (id) do nothing;

-- 2) RLS: o mesmo isolamento por organizacao das outras linhas de boards
--    (principal, apontamentos, contagens). As policies abaixo sao as que a
--    migracao de organizacoes ja criou; recriar aqui deixa este arquivo valer
--    sozinho e garante que a linha de ideias esta coberta.
alter table public.boards enable row level security;

drop policy if exists "ler board (org)" on public.boards;
create policy "ler board (org)"
  on public.boards for select to authenticated
  using (public.eh_membro(org_id));

drop policy if exists "inserir board (org)" on public.boards;
create policy "inserir board (org)"
  on public.boards for insert to authenticated
  with check (org_id is not null and public.eh_membro(org_id));

drop policy if exists "atualizar board (org)" on public.boards;
create policy "atualizar board (org)"
  on public.boards for update to authenticated
  using (public.eh_membro(org_id))
  with check (public.eh_membro(org_id));

commit;

-- Conferencia: uma linha de ideias por organizacao.
-- select id, org_id, jsonb_array_length(dados->'ideias') as ideias from public.boards where id like 'ideias:%';
