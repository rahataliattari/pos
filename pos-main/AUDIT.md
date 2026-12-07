# AUDIT — Universal POS (stage 33)

طریقہ: schema.sql کو حقیقی PostgreSQL 16 پر (Supabase جیسے roles/RLS کے ساتھ) چڑھا کر حملے آزمائے؛ Edge Functions اور کلائنٹ کوڈ پڑھا۔

## سرور (RLS / RPC)
| نتیجہ | تفصیل |
|---|---|
| ✅ ٹھیک | ایک دکان دوسری دکان کا ڈیٹا نہ پڑھ سکتی ہے نہ لکھ سکتی ہے (pos_* RLS) |
| ✅ ٹھیک | anon صارف RPCs نہیں چلا سکتا؛ sync_push پر role/device/expiry کی پابندیاں کام کرتی ہیں |
| ✅ ٹھیک | admin-users: ہر ایکشن پر platform-admin چیک؛ signup: honeypot + IP/روزانہ حد؛ push-notify: ہر ایکشن پر تصدیق/CRON_SECRET |
| 🔧 درست کیا | **پلان کی حد کا بائی پاس**: حذف شدہ پروڈکٹ/بل کو UPDATE سے واپس زندہ کر کے حد توڑی جا سکتی تھی → migration 24 (ٹرگر اب UPDATE پر undelete بھی گنتا ہے؛ آزمایا) |
| ⚠️ باقی (کم خطرہ) | کیشیئر RLS/sync_pull کے ذریعے purchases/expenses/suppliers پڑھ سکتا ہے (UI چھپاتا ہے، سرور نہیں) |
| ⚠️ باقی (کم) | accept_terms میں ممبرشپ چیک نہیں؛ sync_push بیچ سائز کی حد نہیں؛ password-reset درخواستوں کی اسپیم ممکن |

## کلائنٹ
| نتیجہ | تفصیل |
|---|---|
| ✅ | innerHTML میں صارف کا متن esc() سے گزرتا ہے (نام، پتہ، نوٹ، سپورٹ پیغام، رسید) — کوئی غیر escaped راستہ نہیں ملا |
| ✅ | sw.js کی precache فہرست index.html کی تمام scripts/styles کو شامل کرتی ہے |
| ⚠️ | lib/dexie.min.js, supabase.js, zxing.min.js ابھی فراہم نہیں (آپ نے رکھنی ہیں؛ `node tests/check-libs.js`) |
| ✅ | خالی catch صرف غیر اہم جگہوں (signOut، persist، لاگ) پر ہیں |

## مرحلہ 33 کے بعد
migration 25: بیچ حد، کیشیئر کی سرور-سائیڈ پابندی (sync_pull)، accept_terms چیک — تینوں لگ گئے۔ (براہِ راست REST read پر کیشیئر RLS ابھی کھلی ہے۔)

## اگلے قدم
1. Supabase میں `24_plan_limit_undelete.sql` چلائیں۔
2. lib/ فائلیں رکھیں، LIVE_TEST کے حصے 2/3/6 مکمل کریں۔
3. چاہیں تو کیشیئر کی سرور-سائیڈ read پابندی اور sync_push بیچ حد۔
