const CORS = {
    "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        };
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

          Deno.serve(async (req: Request) => {
            if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
              if (req.method !== "POST") return json({ error: "method" }, 405);

                const URL_ = Deno.env.get("SUPABASE_URL")!;
                  const SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
                    const TS = Deno.env.get("TURNSTILE_SECRET");
                      if (!URL_ || !SK || !TS) return json({ error: "not_configured" }, 500);
                        const H = { apikey: SK, Authorization: "Bearer " + SK };

                          let fd: FormData;
                            try { fd = await req.formData(); } catch { return json({ error: "bad_request" }, 400); }

                              const token = String(fd.get("token") || "");
                                if (!token || token.length > 4096) return json({ error: "captcha" }, 400);
                                  const ip = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
                                    const body = new URLSearchParams({ secret: TS, response: token });
                                      if (ip) body.set("remoteip", ip);
                                        try {
                                            const vr = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
                                                const v = await vr.json();
                                                    if (!v.success) return json({ error: "captcha" }, 400);
                                                      } catch { return json({ error: "captcha" }, 400); }

                                                        const f = (k: string) => String(fd.get(k) || "");
                                                          const price = Number(f("price"));
                                                            const file = fd.get("receipt");
                                                              if (!(file instanceof File) || file.size < 100 || file.size > 5 * 1024 * 1024) return json({ error: "bad_image" }, 400);
                                                                const bytes = new Uint8Array(await file.arrayBuffer());
                                                                  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return json({ error: "bad_image" }, 400);
                                                                    if (!isFinite(price)) return json({ error: "bad_price" }, 400);

                                                                      const rr = await fetch(`${URL_}/rest/v1/rpc/order_rate_ok`, {
                                                                          method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: "{}",
                                                                            });
                                                                              if (!rr.ok) return json({ error: "server" }, 500);
                                                                                if ((await rr.json()) !== true) return json({ error: "busy" }, 429);

                                                                                  const path = crypto.randomUUID() + ".jpg";
                                                                                    const up = await fetch(`${URL_}/storage/v1/object/receipts/${path}`, {
                                                                                        method: "POST", headers: { ...H, "Content-Type": "image/jpeg", "x-upsert": "false" }, body: bytes,
                                                                                          });
                                                                                            if (!up.ok) return json({ error: "upload" }, 500);

                                                                                              const or = await fetch(`${URL_}/rest/v1/rpc/submit_order`, {
                                                                                                  method: "POST", headers: { ...H, "Content-Type": "application/json" },
                                                                                                      body: JSON.stringify({
                                                                                                            p_product: f("product"), p_plan: f("plan"), p_price: price,
                                                                                                                  p_contact_type: f("contact_type"), p_contact: f("contact"), p_receipt_path: path,
                                                                                                                      }),
                                                                                                                        });
                                                                                                                          if (!or.ok) {
                                                                                                                              await fetch(`${URL_}/storage/v1/object/receipts/${path}`, { method: "DELETE", headers: H }).catch(() => {});
                                                                                                                                  return json({ error: "order" }, 400);
                                                                                                                                    }
                                                                                                                                      return json({ order_no: await or.json() });
                                                                                                                                      });