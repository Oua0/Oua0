/* 付款后提交订单：联系方式 + 付款截图 -> 生成订单号 */
(function () {
  var cfg = window.SHOP_CONFIG || {};
  var BASE = (cfg.SUPABASE_URL || "").replace(/\/+$/, "");
  var KEY = cfg.SUPABASE_ANON_KEY || "";
  var isJwt = KEY.indexOf("eyJ") === 0;
  function authHdr() { return isJwt ? { Authorization: "Bearer " + KEY } : {}; }
  var SITEKEY = cfg.TURNSTILE_SITEKEY || "";
  var configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(BASE) && KEY.length > 40 && !!SITEKEY;

  var anchor = document.getElementById("order-anchor") || document.querySelector(".contact-box");
  if (!anchor) return;

  var css = document.createElement("style");
  css.textContent =
    ".od-wrap{margin:28px 0;padding:20px;background:#171717;border:1px solid #292929;color:#eee;text-align:left}" +
    ".od-title{font-size:18px;font-weight:bold;margin-bottom:6px}" +
    ".od-sub{font-size:13px;color:#999;line-height:1.6;margin-bottom:16px}" +
    ".od-sum{padding:12px 14px;background:#101010;border:1px solid #292929;font-size:14px;margin-bottom:14px;line-height:1.6}" +
    ".od-sum b{color:var(--accent,#18d968)}" +
    ".od-label{display:block;font-size:13px;color:#bbb;margin:14px 0 6px}" +
    ".od-row{display:flex;gap:8px}" +
    ".od-wrap select,.od-wrap input[type=text]{background:#0c0c0c;color:#fff;border:1px solid #333;padding:12px;font-size:15px;border-radius:0;outline:none;min-width:0}" +
    ".od-wrap select{flex:0 0 112px}.od-wrap input[type=text]{flex:1;width:100%}" +
    ".od-wrap select:focus,.od-wrap input[type=text]:focus{border-color:var(--accent,#18d968)}" +
    ".od-file{display:block;width:100%;padding:16px;border:1px dashed #444;background:#0c0c0c;color:#bbb;font-size:14px;text-align:center;cursor:pointer}" +
    ".od-file input{display:none}" +
    ".od-prev{display:none;max-width:100%;max-height:260px;margin:10px auto 0;border:1px solid #333}" +
    ".od-btn{display:block;width:100%;margin-top:18px;padding:14px;border:0;background:var(--accent,#18d968);color:#04100a;font-size:16px;font-weight:bold;cursor:pointer}" +
    ".od-btn[disabled]{opacity:.55;cursor:default}" +
    ".od-qty{display:inline-flex;align-items:center;gap:5px;margin-left:12px;font-size:13px;color:#ddd}.od-qty input{width:58px!important;flex:none!important;padding:5px!important;background:#111;color:#fff;border:1px solid #555}.tier-item{cursor:pointer}" +
    ".od-err{display:none;margin-top:12px;color:#ff6b6b;font-size:13px;line-height:1.5}" +
    ".od-hp{position:absolute;left:-9999px;opacity:0;height:0;width:0}" +
    ".od-ok{display:none;text-align:center}" +
    ".od-no{font-family:'Share Tech Mono',monospace,monospace;font-size:26px;font-weight:bold;color:var(--accent,#18d968);letter-spacing:.06em;margin:14px 0;word-break:break-all}" +
    ".od-copy{display:inline-block;padding:10px 22px;border:1px solid var(--accent,#18d968);background:none;color:var(--accent,#18d968);font-size:14px;cursor:pointer}" +
    ".od-tip{font-size:13px;color:#aaa;line-height:1.7;margin-top:14px}";
  document.head.appendChild(css);

  var wrap = document.createElement("section");
  wrap.className = "od-wrap";
  wrap.innerHTML =
    '<div id="odForm">' +
    '<div class="od-title">已付款？在这里提交订单</div>' +
    '<div class="od-sub">可同时选择多种卡密规格并设置数量，按合计金额付款后上传一张截图；10 分钟内限提交一次订单。</div>' +
    '<div class="od-sum" id="odSum"></div>' +
    '<label class="od-label">你的联系方式</label>' +
    '<div class="od-row"><select id="odType"><option>QQ</option><option>微信</option><option>Telegram</option><option>邮箱</option></select>' +
    '<input type="text" id="odContact" maxlength="100" placeholder="填写账号 / 号码" autocomplete="off"></div>' +
    '<label class="od-label">付款截图</label>' +
    '<label class="od-file"><span id="odFileTxt">点击选择截图（JPG / PNG）</span><input type="file" id="odFile" accept="image/*"></label>' +
    '<img class="od-prev" id="odPrev" alt="截图预览">' +
    '<input class="od-hp" type="text" id="odHp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
    '<div id="odTs" style="margin-top:16px"></div>' +
    '<div class="od-err" id="odErr"></div>' +
    '<button class="od-btn" id="odBtn" type="button">提交订单</button>' +
    '<div class="od-tip" style="text-align:center">已经提交过？<a href="query.html" style="color:var(--accent,#18d968)">查询订单</a></div>' +
    '</div>' +
    '<div class="od-ok" id="odOk">' +
    '<div class="od-title">订单已提交</div>' +
    '<div class="od-sub">你的订单号</div>' +
    '<div class="od-no" id="odNo"></div>' +
    '<button class="od-copy" id="odCopy" type="button">复制订单号</button>' +
    '<div class="od-tip">请截图或复制保存订单号，联系管理员时报上这个号。<br>管理员核对收款后会按处理时间联系你发货，请耐心等待。<br><a id="odQ" href="query.html" style="color:var(--accent,#18d968)">查询订单状态 →</a></div>' +
    '</div>';
  anchor.parentNode.insertBefore(wrap, anchor);

  var $ = function (id) { return document.getElementById(id); };
  var product = (document.title.split(" - ")[0] || "").replace(/\s*购买(界面)?\s*$/, "").trim() || "商品";

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;", "'": "&#39;" }[c]; }); }
  var tiers = Array.prototype.slice.call(document.querySelectorAll("#tierList .tier-item[data-price]"));
  tiers.forEach(function (el) {
    var q = document.createElement("label"); q.className="od-qty"; q.textContent="数量 ";
    var input=document.createElement("input");input.type="number";input.min="1";input.max="20";input.value="1";input.setAttribute("aria-label","购买数量");
    input.addEventListener("click",function(e){e.stopPropagation()});
    input.addEventListener("input",renderSum);
    q.appendChild(input);el.appendChild(q);
  });
  window.selectTier = function (el) {
    el.classList.toggle("selected");
    renderSum();
  };
  function selection() {
    var items=[], total=0, count=0, valid=true;
    tiers.forEach(function(el){
      if(!el.classList.contains("selected"))return;
      var n=Number(el.querySelector(".od-qty input").value);
      if(!Number.isInteger(n)||n<1||n>20){valid=false;return}
      var left=el.querySelector(".tier-left");
      var plan=(left?left.textContent:el.textContent).replace(/\s+/g," ").trim();
      var price=Number(el.getAttribute("data-price"));
      items.push({plan:plan,quantity:n});total+=price*n;count+=n;
    });
    return {items:items,total:total,count:count,valid:valid&&count<=20};
  }
  function renderSum() {
    var t=selection(), sum=document.getElementById("order-total");
    if(sum)sum.textContent="总计: "+t.total+" 人民币（"+t.count+" 件）";
    $("odSum").innerHTML=t.items.length
      ? "商品：<b>"+esc(product)+"</b><br>规格：<b>"+t.items.map(function(x){return esc(x.plan)+" ×"+x.quantity}).join(" + ")+"</b><br>合计：<b>"+t.total+" 人民币</b>（请按合计金额付款）"
      : "请先在上方选择至少一种卡密规格";
  }
  renderSum();
  var list = document.getElementById("tierList");
  if (list) list.addEventListener("click", function () { setTimeout(renderSum, 0); });
  var deviceId;
  try { deviceId=localStorage.getItem("shop_device_id");
    if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(deviceId||"")){deviceId=uuid();localStorage.setItem("shop_device_id",deviceId)}
  } catch(e){deviceId=uuid()}

  function showErr(m) { var e = $("odErr"); e.textContent = m; e.style.display = m ? "block" : "none"; }

  var file = null;
  $("odFile").addEventListener("change", function () {
    file = this.files && this.files[0] || null;
    var prev = $("odPrev");
    if (!file) { prev.style.display = "none"; $("odFileTxt").textContent = "点击选择截图（JPG / PNG）"; return; }
    $("odFileTxt").textContent = "已选择：" + file.name + "（点击更换）";
    prev.src = URL.createObjectURL(file);
    prev.style.display = "block";
    showErr("");
  });

  function compress(f) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, r = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas");
        c.width = Math.round(w * r); c.height = Math.round(h * r);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error("img")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
      img.src = url;
    });
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  /* Cloudflare Turnstile 人机验证 */
  var tsId = null, tsToken = "";
  if (SITEKEY) {
    var ts = document.createElement("script");
    ts.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    ts.async = true; ts.defer = true;
    ts.onload = function () {
      try {
        tsId = turnstile.render("#odTs", {
          sitekey: SITEKEY, theme: "dark",
          callback: function (t) { tsToken = t; },
          "expired-callback": function () { tsToken = ""; },
          "error-callback": function () { tsToken = ""; }
        });
      } catch (e) { }
    };
    document.head.appendChild(ts);
  }
  function resetTs() { tsToken = ""; try { turnstile.reset(tsId); } catch (e) { } }

  var busy = false;
  $("odBtn").addEventListener("click", function () {
    if (busy) return;
    showErr("");
    if (!configured) { showErr("订单功能尚未配置完成，请直接联系管理员。"); return; }
    if ($("odHp").value) return; // 机器人
    var t = selection();
    if (!t.items.length || !t.valid || !(t.total > 0)) { showErr("请选择卡密规格，单次最多 20 件，每项数量为 1–20。"); return; }
    var contact = $("odContact").value.trim();
    if (contact.length < 2) { showErr("请填写联系方式。"); return; }
    if (!file) { showErr("请上传付款截图。"); return; }
    if (file.size > 20 * 1024 * 1024) { showErr("图片太大，请换一张（20MB 以内）。"); return; }
    if (!tsToken) { showErr("请先完成上方的人机验证。"); return; }

    busy = true; var btn = $("odBtn"); btn.disabled = true; btn.textContent = "提交中…";

    compress(file).then(function (blob) {
      var fd = new FormData();
      fd.append("token", tsToken);
      fd.append("product", product);
      fd.append("items", JSON.stringify(t.items));
      fd.append("price", String(t.total));
      fd.append("device_id", deviceId);
      fd.append("device_info", (navigator.userAgent || "未知设备").slice(0, 200));
      fd.append("contact_type", $("odType").value);
      fd.append("contact", contact);
      fd.append("receipt", blob, "receipt.jpg");
      return fetch(BASE + "/functions/v1/submit-order", {
        method: "POST",
        headers: Object.assign({ apikey: KEY }, authHdr()),
        body: fd
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.order_no) throw new Error(j.error || "order");
        return j.order_no;
      });
    }).then(function (no) {
      $("odNo").textContent = no;
      $("odQ").href = "query.html?no=" + encodeURIComponent(no);
      $("odForm").style.display = "none";
      $("odOk").style.display = "block";
      wrap.scrollIntoView({ behavior: "smooth", block: "center" });
    }).catch(function (e) {
      var m = e && e.message;
      showErr(
        m === "img" ? "这张图片无法读取，请换成 JPG 或 PNG 截图。" :
        m === "captcha" ? "人机验证失败或已过期，请重新验证后再提交。" :
        m === "busy" ? "当前订单较多，请几分钟后再试。" :
        m === "blocked" ? "此浏览器已被管理员限制提交订单。" :
        m === "cooldown" ? "同一设备每 10 分钟只能提交一次订单，请稍后再试。" :
        m === "price" || m === "items" ? "规格或价格有误，请刷新页面重新选择。" :
        "提交失败，请检查网络后重试；如反复失败请直接联系管理员。"
      );
      resetTs();
      btn.disabled = false; btn.textContent = "提交订单"; busy = false;
    });
  });

  $("odCopy").addEventListener("click", function () {
    var no = $("odNo").textContent, b = this;
    function done() { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制订单号"; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(no).then(done, fallback); else fallback();
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = no; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { } document.body.removeChild(ta);
    }
  });
})();
