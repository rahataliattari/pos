// Edge Function: recover — پاس ورڈ ریکوری ای میل OTP کے ذریعے. لاگ اِن کے بغیر کال ہوتی ہے.
// Deploy:  supabase functions deploy recover --no-verify-jwt
// Secrets: supabase secrets set RESEND_API_KEY=... MAIL_FROM="Universal POS <noreply@آپ-کا-ڈومین>"
//   (ای میل بھیجنے کے لیے Resend (resend.com) استعمال ہوتا ہے؛ اپنا ڈومین verify کریں، ورنہ صرف آپ کے اپنے ای میل پر جاتی ہے.)
// دو action:
//   {action:'set_email', email, password} + لاگ اِن کا Authorization ٹوکن -> پروفائل سے ریکوری ای میل لگانا/بدلنا.
//   {action:'send',   phone, email}                  -> اگر نمبر+ای میل ریکارڈ سے ملیں تو 6 ہندسوں کا کوڈ ای میل پر بھیجتا ہے.
//   {action:'verify', phone, email, code, password}  -> کوڈ درست ہو تو نیا پاس ورڈ لگا دیتا ہے.
// جواب 'send' میں ہمیشہ ایک جیسا ہوتا ہے، تاکہ باہر والا نہ جان سکے کہ یہ نمبر/ای میل رجسٹر ہے یا نہیں.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (code: string, s = 400) => json({ error: code }, s);
const DOMAIN = Deno.env.get('LOGIN_DOMAIN') ?? 'pos-login.app';
const OTP_MINUTES = 10, MAX_ATTEMPTS = 5, PER_USER_HOUR = 3, PER_IP_HOUR = 10;

const toLoginEmail = (p: string) => {
  let d = String(p || '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6F0)).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  if (!/^923\d{9}$/.test(d)) throw new Error('bad_phone');
  return `${d}@${DOMAIN}`;
};
const normMail = (e: unknown) => String(e ?? '').trim().toLowerCase();
const okMail = (e: string) => e.length <= 120 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(e);
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

async function sendMail(to: string, code: string) {
  const key = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('MAIL_FROM');
  if (!key || !from) throw new Error('mail_not_configured');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: 'Universal POS — پاس ورڈ ریکوری کوڈ / Password recovery code',
      html: `<div style="font-family:sans-serif;direction:rtl;text-align:right"><p>آپ کا پاس ورڈ ریکوری کوڈ:</p><p style="font-size:28px;letter-spacing:6px;direction:ltr;text-align:center"><b>${code}</b></p><p>یہ کوڈ ${OTP_MINUTES} منٹ کے لیے ہے۔ اگر آپ نے درخواست نہیں کی تو اس ای میل کو نظر انداز کریں۔</p><hr><p style="direction:ltr;text-align:left">Your password recovery code is above. It is valid for ${OTP_MINUTES} minutes. If you did not request it, ignore this email.</p></div>` }) });
  if (!r.ok) throw new Error('mail_failed');
}

// Password rule — same as the Supabase Auth settings (min 8, "Letters and digits") and the app: 8 to 72 bytes, at least one English letter and one digit.
const validPassword = (p: unknown) => { const s = String(p ?? ''); return s.length >= 8 && new TextEncoder().encode(s).length <= 72 && /[A-Za-z]/.test(s) && /[0-9]/.test(s); };

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('method', 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const b = await req.json();
    if (b.action === 'set_email') {                                   // لاگ اِن صارف اپنی ریکوری ای میل لگائے/بدلے — پاس ورڈ سے تصدیق
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: ud } = token ? await admin.auth.getUser(token) : { data: { user: null } };
      const u = ud?.user; if (!u || !u.email) return fail('not_logged_in', 401);
      const mail = normMail(b.email); if (!okMail(mail)) return fail('bad_email');
      const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
      const { error: pe } = await anon.auth.signInWithPassword({ email: u.email, password: String(b.password ?? '') });
      if (pe) return fail('bad_password_now', 403);
      const { error } = await admin.from('account_recovery').upsert({ user_id: u.id, email: mail, updated_at: new Date().toISOString() });
      if (error) return fail('server: ' + error.message, 500);
      await admin.from('audit_log').insert({ id: crypto.randomUUID(), actor: 'recover', action: 'recovery_email_set', target: u.id, detail: '' });
      return json({ ok: true });
    }
    const ip = (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown').split(',')[0].trim().slice(0, 64);
    let loginEmail: string; try { loginEmail = toLoginEmail(b.phone); } catch { return fail('bad_phone'); }
    const mail = normMail(b.email); if (!okMail(mail)) return fail('bad_email');
    const since = new Date(Date.now() - 3600e3).toISOString();

    // اس نمبر کا صارف اور اس کی ریکارڈ شدہ ای میل (جوڑ نہ بنے تو match=false، باہر والے کو فرق نہیں بتاتے)
    let uid: string | null = null;
    const { data: found } = await admin.rpc('recovery_find_user', { p_login_email: loginEmail });
    if (found) { const { data: rec } = await admin.from('account_recovery').select('email').eq('user_id', found).maybeSingle(); if (rec && normMail(rec.email) === mail) uid = found as string; }

    if (b.action === 'send') {
      const { count: ipN } = await admin.from('recovery_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('at', since);
      if ((ipN ?? 0) >= PER_IP_HOUR) return fail('too_many', 429);
      await admin.from('recovery_attempts').insert({ ip });                                                    // ہر کوشش گنی جاتی ہے (چاہے نمبر/ای میل نہ ملے)
      if (!uid) return json({ ok: true });
      const { count: uN } = await admin.from('recovery_otps').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', since);
      if ((uN ?? 0) >= PER_USER_HOUR) return fail('too_many', 429);
      const code = newCode();
      await admin.from('recovery_otps').update({ used: true }).eq('user_id', uid).eq('used', false);          // پرانے کوڈ بند
      await admin.from('recovery_otps').insert({ user_id: uid, code_hash: await sha(code + ':' + uid), expires_at: new Date(Date.now() + OTP_MINUTES * 60e3).toISOString(), ip });
      try { await sendMail(mail, code); } catch (e) { return fail(String((e as Error).message), 500); }
      return json({ ok: true });
    }

    if (b.action === 'verify') {
      const code = String(b.code ?? '').replace(/\D/g, ''), password = String(b.password ?? '');
      if (code.length !== 6) return fail('bad_code');
      if (!validPassword(password)) return fail('bad_password');
      if (!uid) return fail('bad_code');
      const { data: otp } = await admin.from('recovery_otps').select('*').eq('user_id', uid).eq('used', false).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!otp || new Date(otp.expires_at).getTime() < Date.now()) return fail('code_expired');
      if (otp.attempts >= MAX_ATTEMPTS) { await admin.from('recovery_otps').update({ used: true }).eq('id', otp.id); return fail('too_many', 429); }
      if (otp.code_hash !== await sha(code + ':' + uid)) { await admin.from('recovery_otps').update({ attempts: otp.attempts + 1 }).eq('id', otp.id); return fail('bad_code'); }
      await admin.from('recovery_otps').update({ used: true }).eq('id', otp.id);
      const { error } = await admin.auth.admin.updateUserById(uid, { password });
      if (error) return fail('server: ' + error.message, 500);
      await admin.from('audit_log').insert({ id: crypto.randomUUID(), actor: 'recover', action: 'password_recovered', target: uid, detail: 'email_otp' });
      return json({ ok: true });
    }
    return fail('bad_action');
  } catch (e) { return fail('server: ' + String((e as Error).message || e), 500); }
});
