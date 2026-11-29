-- Universal POS — پلانز اور ٹرائل/ڈیمو کے دن (صرف دیکھنے کے لیے)
select 'پلانز' as what, string_agg(id || ' (محصولات ' || coalesce(max_products, 0) || ', بل ' || coalesce(max_bills, 0) || ', ڈیوائسز ' || coalesce(max_devices, 1) || ')', ' | ') as info from public.plans
union all
select 'ٹرائل / ڈیمو کے دن', 'trial_days=' || trial_days || ', demo_days=' || demo_days from public.platform_settings where id = 1;
