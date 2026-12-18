const PRODUCTS = new Set(['CZK','Sacred Modz','ASHESZ','FKER']);
const headers = { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store' };
function reply(res, status, data) { res.status(status).setHeader('Content-Type',headers['content-type']); res.setHeader('Cache-Control','no-store'); res.end(JSON.stringify(data)); }
function config() { const url=process.env.SUPABASE_URL; const key=process.env.SUPABASE_SERVICE_ROLE_KEY; if(!url||!key) throw new Error('Server configuration missing'); return {url:url.replace(/\/$/,''),key}; }
async function db(path, options={}) { const {url,key}=config(); const r=await fetch(url+'/rest/v1/'+path,{...options,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=representation',...(options.headers||{})}}); const text=await r.text(); if(!r.ok) throw new Error('Database request failed: '+r.status+' '+text.slice(0,300)); return text?JSON.parse(text):[]; }
module.exports=async function(req,res){
 if(req.method==='POST'){
  try {
   const body=typeof req.body==='object'&&req.body?req.body:JSON.parse(req.body||'{}');
   const product=String(body.product||'').trim(); const contact=String(body.contact||'').trim(); const payment=String(body.payment_ref||'').trim(); const note=String(body.note||'').trim();
   if(!PRODUCTS.has(product)||contact.length<2||contact.length>120||payment.length<3||payment.length>100||note.length>500) return reply(res,400,{error:'请检查商品、联系方式和付款订单号。'});
   const order_no='O'+Date.now().toString(36).toUpperCase()+crypto.randomUUID().slice(0,6).toUpperCase();
   const rows=await db('orders',{method:'POST',body:JSON.stringify({order_no,product,contact,payment_ref:payment,note,status:'pending'})});
   return reply(res,201,{order_no:rows[0].order_no,status:'待核实'});
  } catch(e){ console.error(e.message); return reply(res,500,{error:'提交失败，请稍后重试或联系店主。'}); }
 }
 if(req.method==='GET'){
  if(!process.env.ADMIN_PASSWORD||req.headers['x-admin-password']!==process.env.ADMIN_PASSWORD) return reply(res,401,{error:'未授权'});
  try { const rows=await db('orders?select=id,order_no,product,contact,payment_ref,note,status,created_at&order=created_at.desc&limit=200'); return reply(res,200,rows); }
  catch(e){console.error(e.message);return reply(res,500,{error:'读取订单失败'});}
 }
 res.setHeader('Allow','GET, POST'); return reply(res,405,{error:'Method not allowed'});
};
