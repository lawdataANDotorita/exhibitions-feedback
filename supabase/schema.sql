-- רושם — מערכת התרשמויות מתערוכות
-- להריץ פעם אחת ב-Supabase: SQL Editor → New query → להדביק → Run
--
-- מודל אבטחה:
--   הטבלאות סגורות לגמרי לגישה ישירה (RLS בלי מדיניות).
--   כל הגישה עוברת דרך ארבע פונקציות:
--     create_exhibition  — כל אחד יכול ליצור תערוכה, ומקבל מפתח ניהול סודי
--     get_exhibition     — שם התערוכה, לטופס של המבקרים
--     submit_response    — מבקר שולח התרשמות (כתיבה בלבד)
--     get_results / delete_response — רק מי שמחזיק במפתח הניהול

create extension if not exists pgcrypto;

-- ---------- טבלאות ----------

create table if not exists public.exhibitions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  venue       text check (char_length(venue) <= 120),
  question    text check (char_length(question) <= 200),
  admin_token uuid not null default gen_random_uuid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.responses (
  id            bigint generated always as identity primary key,
  exhibition_id uuid not null references public.exhibitions(id) on delete cascade,
  rating        smallint not null check (rating between 1 and 5),
  word          text check (char_length(word) <= 40),
  body          text check (char_length(body) <= 2000),
  created_at    timestamptz not null default now()
);

create index if not exists responses_exhibition_idx
  on public.responses (exhibition_id, created_at desc);

alter table public.exhibitions enable row level security;
alter table public.responses   enable row level security;

revoke all on public.exhibitions from anon, authenticated;
revoke all on public.responses   from anon, authenticated;

-- ---------- פונקציות ----------

create or replace function public.create_exhibition(
  p_name text, p_venue text default null, p_question text default null)
returns table (id uuid, admin_token uuid)
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'name is required';
  end if;
  return query
    insert into exhibitions as e (name, venue, question)
    values (btrim(p_name),
            nullif(btrim(p_venue), ''),
            nullif(btrim(p_question), ''))
    returning e.id, e.admin_token;
end $$;

create or replace function public.get_exhibition(p_id uuid)
returns table (id uuid, name text, venue text, question text)
language sql stable security definer set search_path = public as $$
  select e.id, e.name, e.venue, e.question
  from exhibitions e where e.id = p_id;
$$;

create or replace function public.submit_response(
  p_exhibition_id uuid, p_rating int, p_word text default null, p_body text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into responses (exhibition_id, rating, word, body)
  values (p_exhibition_id, p_rating,
          nullif(btrim(p_word), ''),
          nullif(btrim(p_body), ''));
end $$;

create or replace function public.get_results(p_id uuid, p_token uuid)
returns table (id bigint, rating smallint, word text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from exhibitions e where e.id = p_id and e.admin_token = p_token) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select r.id, r.rating, r.word, r.body, r.created_at
    from responses r where r.exhibition_id = p_id
    order by r.created_at desc;
end $$;

create or replace function public.delete_response(p_id uuid, p_token uuid, p_response_id bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from exhibitions e where e.id = p_id and e.admin_token = p_token) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from responses r where r.id = p_response_id and r.exhibition_id = p_id;
end $$;

-- רק הפונקציות פתוחות לציבור
revoke execute on function public.create_exhibition(text, text, text)       from public;
revoke execute on function public.get_exhibition(uuid)                      from public;
revoke execute on function public.submit_response(uuid, int, text, text)    from public;
revoke execute on function public.get_results(uuid, uuid)                   from public;
revoke execute on function public.delete_response(uuid, uuid, bigint)       from public;

grant execute on function public.create_exhibition(text, text, text)    to anon, authenticated;
grant execute on function public.get_exhibition(uuid)                   to anon, authenticated;
grant execute on function public.submit_response(uuid, int, text, text) to anon, authenticated;
grant execute on function public.get_results(uuid, uuid)                to anon, authenticated;
grant execute on function public.delete_response(uuid, uuid, bigint)    to anon, authenticated;
