// 와인 라벨 사진을 Claude에게 보내 와인 정보를 JSON으로 받아 오는 Supabase Edge Function.
// 필요한 비밀값: ANTHROPIC_API_KEY (대시보드 > Edge Functions > Secrets)
// 셀러 멤버(cellar_members)로 로그인한 사람만 호출할 수 있습니다.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = `당신은 소믈리에입니다. 사용자가 보낸 와인 라벨 사진을 읽고, 그 와인에 대해 알려진 정보와 전문 지식으로 셀러 기록을 채웁니다.
- name, producer, region은 라벨에 적힌 원어 표기를 따르되 region은 "국가 지역" 형식의 한국어로 씁니다(예: 프랑스 보르도 생쥘리앙).
- grape는 한국어 품종명으로, 블렌딩 비율을 알면 함께 씁니다(예: 카베르네 소비뇽 70%, 메를로 30%).
- body, acid, tannin, sweet는 이 와인(또는 같은 생산자·산지·스타일)의 전형적인 수준을 1~5 정수로 매깁니다. 화이트·로제·스파클링의 tannin은 보통 1입니다.
- notes는 향과 맛의 특징을 한국어 한두 문장으로, pair는 어울리는 음식 3~4가지를 쉼표로 구분한 한국어로 씁니다.
- drink_from, drink_to는 빈티지와 스타일로 추정한 시음 적기(연도)입니다. 빈티지가 없는 와인(NV)은 vintage를 0으로 두고 올해 기준으로 추정합니다.
- 라벨이 흐리거나 와인이 확실하지 않으면 보이는 정보로 최선을 다해 추정하고 confidence를 low로 둡니다. 와인 라벨이 아니면 is_wine_label을 false로 둡니다.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_wine_label", "confidence", "name", "producer", "vintage", "type", "grape", "region",
    "body", "acid", "tannin", "sweet", "notes", "pair", "drink_from", "drink_to"],
  properties: {
    is_wine_label: { type: "boolean" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    name: { type: "string" },
    producer: { type: "string" },
    vintage: { type: "integer", description: "0 if non-vintage or unreadable" },
    type: { type: "string", enum: ["red", "white", "rose", "sparkling", "dessert"] },
    grape: { type: "string" },
    region: { type: "string" },
    body: { type: "integer", description: "1-5" },
    acid: { type: "integer", description: "1-5" },
    tannin: { type: "integer", description: "1-5" },
    sweet: { type: "integer", description: "1-5" },
    notes: { type: "string" },
    pair: { type: "string" },
    drink_from: { type: "integer" },
    drink_to: { type: "integer" },
  },
};

const clamp = (n: unknown, lo: number, hi: number) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // 1. 호출한 사람이 셀러 멤버인지 확인
  const authHeader = req.headers.get("Authorization") ?? "";
  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: isMember, error: memberErr } = await sb.rpc("is_cellar_member");
  if (memberErr || !isMember) return json({ error: "not_member" }, 403);

  // 2. 사진 받기
  let image = "", mediaType = "image/jpeg";
  try {
    const body = await req.json();
    image = String(body.image ?? "");
    if (["image/jpeg", "image/png", "image/webp"].includes(body.media_type)) mediaType = body.media_type;
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (!image || image.length > 7_000_000) return json({ error: "bad_image" }, 400);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "no_api_key" }, 500);
  const client = new Anthropic({ apiKey });
  const year = new Date().getFullYear();

  // 3. Claude에게 라벨 분석 요청
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
          { type: "text", text: `이 와인 라벨을 분석해 주세요. 올해는 ${year}년입니다.` },
        ],
      }],
    // deno-lint-ignore no-explicit-any
    } as any);

    if (response.stop_reason === "refusal") return json({ error: "refused" }, 422);
    // deno-lint-ignore no-explicit-any
    const text = (response.content as any[]).find((b) => b.type === "text")?.text;
    if (!text) return json({ error: "empty" }, 502);
    const r = JSON.parse(text);
    if (!r.is_wine_label) return json({ error: "not_wine_label" }, 422);

    const vintage = clamp(r.vintage, 0, 2100);
    let from = clamp(r.drink_from, 1900, 2150), to = clamp(r.drink_to, 1900, 2150);
    if (from && to && from > to) [from, to] = [to, from];
    return json({
      confidence: r.confidence,
      wine: {
        name: String(r.name).slice(0, 120),
        producer: String(r.producer).slice(0, 80),
        vintage: vintage && vintage >= 1900 ? vintage : null,
        type: r.type,
        grape: String(r.grape).slice(0, 120),
        region: String(r.region).slice(0, 80),
        body: clamp(r.body, 1, 5), acid: clamp(r.acid, 1, 5),
        tannin: clamp(r.tannin, 1, 5), sweet: clamp(r.sweet, 1, 5),
        notes: String(r.notes).slice(0, 600),
        pair: String(r.pair).slice(0, 200),
        from, to,
      },
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "bad_api_key" }, 500);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "rate_limited" }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: "claude_error", status: e.status }, 502);
    return json({ error: "server_error" }, 500);
  }
});
