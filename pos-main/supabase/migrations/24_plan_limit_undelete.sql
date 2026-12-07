-- 24: حذف شدہ پروڈکٹ/بل کو واپس زندہ کر کے پلان کی حد توڑنے کا راستہ بند
create or replace function public.enforce_plan_limit() returns trigger
  language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  if new.deleted_at is not null then return new; end if;
  -- UPDATE پر صرف "حذف شدہ کو واپس زندہ کرنا" گنا جائے (ورنہ حد بائی پاس ہو سکتی تھی)
  if tg_op = 'UPDATE' and old.deleted_at is null then return new; end if;
  if tg_table_name = 'pos_products' then
    select coalesce(pl.max_products, 0) into v_max from public.shops s left join public.plans pl on pl.id = s.plan_id where s.id = new.shop_id;
    if coalesce(v_max, 0) > 0 then
      select count(*) into v_n from public.pos_products where shop_id = new.shop_id and deleted_at is null;
      if v_n >= v_max then raise exception 'plan_limit_products' using errcode = '42501'; end if;
    end if;
  elsif tg_table_name = 'pos_sales' then
    select coalesce(pl.max_bills, 0) into v_max from public.shops s left join public.plans pl on pl.id = s.plan_id where s.id = new.shop_id;
    if coalesce(v_max, 0) > 0 then
      select count(*) into v_n from public.pos_sales where shop_id = new.shop_id and deleted_at is null;
      if v_n >= v_max then raise exception 'plan_limit_bills' using errcode = '42501'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_limit_products on public.pos_products;
create trigger trg_limit_products before insert or update on public.pos_products for each row execute function public.enforce_plan_limit();
drop trigger if exists trg_limit_sales on public.pos_sales;
create trigger trg_limit_sales before insert or update on public.pos_sales for each row execute function public.enforce_plan_limit();
