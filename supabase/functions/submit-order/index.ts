// Deploy: supabase functions deploy submit-order --no-verify-jwt
// Secrets: SUPABASE_SERVICE_ROLE_KEY, existing TURNSTILE_SECRET (SUPABASE_URL is injected).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type' };
const json = (status: number, data: Record<string, unknown>) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const catalog: Record<string, Record<string, number>> = {
  CZK: { '3天(容器/一体)':14, '7天(容器/一体)':26, '30天(容器/一体)':62, '永久(容器)':50, '永久(一体)':75 },
  ASHESZ: { '3天':18, '7天':28, '10天':40, '15天':46, '30天':75, '60天':110, '90天':160, '永久':420 },
  FKER: { '3天':18, '7天':28, '14天':50, '31天':70, '永久':140 },
  'Sacred Modz': { '3天':16, '7天':24, '15天':40, '30天':60, '60天':80, '90天':105, '永久':208 },
};
const te = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes).map(x => x.toString(16).padStart(2,'0')).join('');
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json(405, { error:'method' });
  const url = Deno.env.get('SUPABASE_URL'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), secret = Deno.env.get('TURNSTILE_SECRET') || Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!url || !service || !secret) return json(503, { error:'server_config' });
  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error:'form' }); }
  const read = (key: string) => String(form.get(key) || '').trim();
  const token=read('token'), rawDevice=read('device_id'), product=read('product'), contact=read('contact'), contactType=read('contact_type');
  const receipt=form.get('receipt');
  if (!/^[0-9a-f-]{36}$/i.test(rawDevice) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawDevice)) return json(400,{error:'device'});
  if (!(receipt instanceof File) || receipt.size < 100 || receipt.size > 5242880 || receipt.type !== 'image/jpeg') return json(400,{error:'receipt'});
  const imageBytes=new Uint8Array(await receipt.arrayBuffer());
  if (imageBytes[0]!==0xff || imageBytes[1]!==0xd8 || imageBytes[2]!==0xff) return json(400,{error:'receipt'});
  if (!['QQ','微信','Telegram','邮箱'].includes(contactType) || contact.length < 2 || contact.length > 100) return json(400,{error:'contact'});
  let items: { plan:string; quantity:number }[];
  try { items=JSON.parse(read('items')); } catch { return json(400,{error:'items'}); }
  if (!Array.isArray(items) || items.length < 1 || items.length > 20 || !catalog[product]) return json(400,{error:'items'});
  let total=0, count=0; const plans: string[]=[];
  for (const item of items) {
    if (!item || typeof item.plan !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20 || !Object.prototype.hasOwnProperty.call(catalog[product],item.plan)) return json(400,{error:'items'});
    total += catalog[product][item.plan]*item.quantity; count += item.quantity;
    plans.push(item.plan+' ×'+item.quantity);
  }
  if (count > 20 || total > 100000 || plans.join(' + ').length > 1000) return json(400,{error:'items'});
  if (Number(read('price')) !== total) return json(400,{error:'price'});
  if (!token) return json(400,{error:'captcha'});
  try {
    const ip=req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for')||'').split(',')[0].trim();
    const verifyBody=new URLSearchParams({secret,response:token}); if(ip)verifyBody.set('remoteip',ip);
    const answer=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:verifyBody});
    if (!answer.ok || !(await answer.json()).success) return json(403,{error:'captcha'});
  } catch { return json(502,{error:'captcha'}); }
  const deviceId=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode(rawDevice.toLowerCase()))));
  const db=createClient(url,service,{auth:{persistSession:false}});
  // Early check avoids uploading screenshots for already blocked/cooling-down devices;
  // the authoritative race-safe check is still performed inside submit_checked_order.
  const { data: blocked, error: be }=await db.from('shop_blocked_devices').select('device_id').eq('device_id',deviceId).maybeSingle();
  if (be) { console.error('blocked_devices query:', be); return json(503,{error:'blocked_devices_query'}); }
  if (blocked) return json(403,{error:'blocked'});
  const { data: recent, error: re }=await db.from('shop_submission_limits').select('last_submitted_at').eq('device_id',deviceId).maybeSingle();
  if (re) { console.error('submission_limits query:', re); return json(503,{error:'submission_limits_query'}); }
  if (recent && Date.now()-new Date(recent.last_submitted_at).getTime()<600000) return json(429,{error:'cooldown'});
  // Keep the existing global order_rate_ok throttle in addition to per-device cooldown.
  const {data: globalOk,error:globalErr}=await db.rpc('order_rate_ok');
  if(globalErr) { console.error('order_rate_ok rpc:', globalErr); return json(503,{error:'global_rate_query'}); }
  if(globalOk!==true) return json(429,{error:'busy'});
  const path=crypto.randomUUID()+'.jpg';
  const { error: up }=await db.storage.from('receipts').upload(path,receipt,{contentType:'image/jpeg',upsert:false});
  if (up) return json(502,{error:'upload'});
  const { data: no, error }=await db.rpc('submit_checked_order',{
    p_product:product,p_plan:plans.join(' + '),p_price:total,p_contact_type:contactType,p_contact:contact,
    p_receipt_path:path,p_device_id:deviceId,p_device_info:read('device_info').slice(0,200)
  });
  if (error || !no) {
    await db.storage.from('receipts').remove([path]);
    const msg=error?.message || '';
    return json(msg.includes('blocked')?403:msg.includes('cooldown')?429:502,{error:msg.includes('blocked')?'blocked':msg.includes('cooldown')?'cooldown':'order'});
  }
  return json(200,{order_no:no});
});
