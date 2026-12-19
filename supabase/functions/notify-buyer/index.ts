// Deploy: supabase functions deploy notify-buyer --no-verify-jwt
// Secrets: SMTP_USER (你的QQ邮箱), SMTP_PASS (QQ邮箱授权码), NOTIFY_SECRET (与SQL里 notify_secret 相同)
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]!));
const ok = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method !== 'POST') return ok(405, { error: 'method' });
  const secret = Deno.env.get('NOTIFY_SECRET'), user = Deno.env.get('SMTP_USER'), pass = Deno.env.get('SMTP_PASS');
  if (!secret || !user || !pass) return ok(503, { error: 'server_config' });
  if (req.headers.get('x-notify-secret') !== secret) return ok(401, { error: 'auth' });

  let o: Record<string, string>;
  try { o = await req.json(); } catch { return ok(400, { error: 'json' }); }
  const contact = String(o.contact || '').trim();
  let to = '';
  if (o.contact_type === 'QQ' && /^[1-9][0-9]{4,10}$/.test(contact)) to = contact + '@qq.com';
  else if (o.contact_type === '邮箱' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && contact.length <= 100) to = contact;
  if (!to) return ok(200, { skipped: 'no valid address' });
  if (!/^[0-9]{8}-[A-Z0-9]{6}$/.test(String(o.order_no))) return ok(400, { error: 'order_no' });

  const text = `你的订单 ${o.order_no} 已发货。\n商品：${o.product}\n规格：${o.plan}\n\n请打开订单查询页，输入订单号查看发货内容。\n（本邮件不含卡密，请勿回复。）`;
  const html = `<p>你的订单 <b>${esc(o.order_no)}</b> 已发货。</p><p>商品：${esc(o.product)}<br>规格：${esc(o.plan)}</p><p>请打开订单查询页，输入订单号查看发货内容。<br>（本邮件不含卡密，请勿回复。）</p>`;
  const client = new SMTPClient({ connection: { hostname: 'smtp.qq.com', port: 465, tls: true, auth: { username: user, password: pass } } });
  try {
    await client.send({ from: user, to, subject: `订单 ${o.order_no} 已发货`, content: text, html });
    await client.close();
    return ok(200, { sent: true });
  } catch (e) {
    console.error('smtp failed', e);
    try { await client.close(); } catch { /* ignore */ }
    return ok(502, { error: 'smtp' });
  }
});
