-- Universal POS — ریکوری ای میل + OTP (پاس ورڈ بھول گئے). 25 کے بعد.
-- Supabase Dashboard > SQL Editor میں ایک بار چلائیں (دوبارہ چلانا محفوظ ہے).
-- لاگ اِن اب بھی صرف موبائل نمبر سے ہے؛ ای میل صرف ریکوری کے لیے الگ محفوظ ہوتی ہے (auth.users کی تکنیکی ای میل نہیں بدلتی).

-- 1) ہر صارف کی ریکوری ای میل
create table if not exists public.account_recovery (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.account_recovery enable row level security;
drop policy if exists sa_all on public.account_recovery;
create policy sa_all on public.account_recovery for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
-- عام صارف کے لیے کوئی policy نہیں: صرف سرور فنکشن (service role) پڑھتا/لکھتا ہے.

-- 2) OTP کوڈ (صرف hash محفوظ، کوڈ خود نہیں)
create table if not exists public.recovery_otps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used boolean not null default false,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists recovery_otps_user_at on public.recovery_otps (user_id, created_at desc);
create index if not exists recovery_otps_ip_at on public.recovery_otps (ip, created_at desc);
alter table public.recovery_otps enable row level security;
drop policy if exists sa_all on public.recovery_otps;
create policy sa_all on public.recovery_otps for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

notify pgrst, 'reload schema';

-- 2b) فی IP کوششوں کی گنتی (ریکوری کا غلط استعمال روکنے کے لیے)
create table if not exists public.recovery_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists recovery_attempts_ip_at on public.recovery_attempts (ip, at);
alter table public.recovery_attempts enable row level security;
drop policy if exists sa_all on public.recovery_attempts;
create policy sa_all on public.recovery_attempts for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

-- 3) سرور فنکشن کے لیے: تکنیکی لاگ اِن ای میل سے user_id ڈھونڈنا (صرف service role)
create or replace function public.recovery_find_user(p_login_email text) returns uuid
  language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where email = lower(p_login_email) limit 1
$$;
revoke all on function public.recovery_find_user(text) from public, anon, authenticated;
grant execute on function public.recovery_find_user(text) to service_role;
notify pgrst, 'reload schema';

-- 4) لاگ اِن صارف اپنی ریکوری ای میل دیکھ سکے (پروفائل میں). بدلنے کے لیے پاس ورڈ ضروری ہے، وہ recover فنکشن (action: set_email) کرتا ہے.
create or replace function public.my_recovery_email() returns text
  language sql stable security definer set search_path = public as $$
  select email from public.account_recovery where user_id = auth.uid()
$$;
grant execute on function public.my_recovery_email() to authenticated;
notify pgrst, 'reload schema';
