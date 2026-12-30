// Sends Apps Kita notifications. Deploy in Supabase -> Edge Functions with the
// name "push" and "Verify JWT" turned OFF (the function checks callers itself).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

// The signing keys are created on first use and kept where only this function can read them.
async function keys() {
  let row = must(await db.from("push_keys").select("*").eq("id", 1).maybeSingle()) as any;
  if (!row) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_keys").insert({ id: 1, public_key: k.publicKey, private_key: k.privateKey });
    row = must(await db.from("push_keys").select("*").eq("id", 1).single());
  }
  return row;
}

// Only real browser push services; a saved address must not point anywhere else.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

async function send(userId: string, text: (ms: boolean) => string) {
  const rows = must(await db.from("push_subs").select("*").eq("user_id", userId)) as any[];
  if (!rows.length) return 0;
  const k = await keys();
  let sent = 0;
  for (const row of rows) {
    try {
      const url = new URL(row.sub.endpoint);
      if (url.protocol !== "https:" || !PUSH_HOSTS.test(url.hostname)) continue;
      await webpush.sendNotification(row.sub, JSON.stringify({ title: "Apps Kita", body: text(row.lang === "ms") }), {
        vapidDetails: { subject: "https://github.com/nuuralatiqullah-oss/apps-kita", publicKey: k.public_key, privateKey: k.private_key },
        TTL: 86400,
        urgency: "high", // otherwise a sleeping phone may hold it back
      });
      sent++;
    } catch (e: any) {
      // The phone unsubscribed: forget it.
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subs").delete().eq("endpoint", row.endpoint);
      else console.error(e?.statusCode || e?.message);
    }
  }
  return sent;
}

const pad = (n: number) => String(n).padStart(2, "0");
const malaysiaDay = (offset: number) => new Date(Date.now() + 8 * 36e5 + offset * 864e5).toISOString().slice(0, 10);
export function occursOn(d: { date: string; repeat?: string }, day: string) {
  if (day < d.date) return false;
  if (day === d.date) return true;
  const a = new Date(d.date + "T00:00:00Z"), b = new Date(day + "T00:00:00Z");
  const last = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const sameDay = b.getUTCDate() === Math.min(a.getUTCDate(), last);
  if (d.repeat === "weekly") return Math.round((+b - +a) / 864e5) % 7 === 0;
  if (d.repeat === "monthly") return sameDay;
  if (d.repeat === "yearly") return sameDay && a.getUTCMonth() === b.getUTCMonth();
  return false;
}

async function daily() {
  const today = malaysiaDay(0), tomorrow = malaysiaDay(1);
  // One run a day, however many times this is called.
  const first = await db.from("push_log").insert({ day: today });
  if (first.error) return { skipped: true };
  const subs = must(await db.from("push_subs").select("user_id")) as any[];
  if (!subs.length) return { sent: 0 };
  const profiles = must(await db.from("profiles").select("user_id,couple_id,name,birthday")) as any[];
  let sent = 0;
  for (const userId of new Set(subs.map((s) => s.user_id))) {
    const me = profiles.find((p) => p.user_id === userId);
    if (!me) continue;
    const couple = must(await db.from("couples").select("together_since").eq("id", me.couple_id).single()) as any;
    const items = must(await db.from("items").select("kind,data").eq("couple_id", me.couple_id)
      .in("kind", ["event", "task"]).is("deleted_at", null)) as any[];
    const dates: { date: string; repeat?: string; title: string; titleMs?: string }[] =
      items.filter((i) => i.kind === "event").map((i) => i.data);
    for (const p of profiles.filter((p) => p.couple_id === me.couple_id && p.birthday)) {
      dates.push({ date: p.birthday, repeat: "yearly", title: `${p.name}'s birthday`, titleMs: `Hari lahir ${p.name}` });
    }
    if (couple.together_since) dates.push({ date: couple.together_since, repeat: "yearly", title: "Our anniversary", titleMs: "Ulang tahun kita" });
    const due = items.filter((i) => i.kind === "task" && !i.data.done && i.data.due === today).map((i) => i.data.title);
    const onDay = (day: string, ms: boolean) => dates.filter((d) => occursOn(d, day)).map((d) => (ms && d.titleMs) || d.title);
    if (!onDay(today, false).length && !onDay(tomorrow, false).length && !due.length) continue;
    sent += await send(userId, (ms) => [
      onDay(today, ms).length ? `${ms ? "Hari ini" : "Today"}: ${onDay(today, ms).join(", ")}` : "",
      onDay(tomorrow, ms).length ? `${ms ? "Esok" : "Tomorrow"}: ${onDay(tomorrow, ms).join(", ")}` : "",
      due.length ? `${ms ? "Tugasan hari ini" : "Tasks due today"}: ${due.join(", ")}` : "",
    ].filter(Boolean).join("\n").slice(0, 300));
  }
  return { sent };
}

const MESSAGES: Record<string, [string, string]> = {
  note: ["left you a note", "tinggalkan nota untuk anda"],
  answer: ["answered today's question", "dah jawab soalan hari ini"],
  memory: ["added a memory", "tambah satu kenangan"],
  wish: ["added a wish", "tambah satu hajat"],
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { type } = await req.json();
    if (type === "daily") return reply(await daily());
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data } = await db.auth.getUser(token);
    if (!data?.user) return reply({ error: "not signed in" }, 401);
    if (type === "key") return reply({ key: (await keys()).public_key });
    const me = must(await db.from("profiles").select("couple_id,name").eq("user_id", data.user.id).single()) as any;
    if (type === "test") {
      return reply({ sent: await send(data.user.id, (ms) => ms ? "Notifikasi berfungsi 🎉" : "Notifications work 🎉") });
    }
    if (!Object.hasOwn(MESSAGES, type)) return reply({ error: "unknown type" }, 400);
    const partners = must(await db.from("profiles").select("user_id").eq("couple_id", me.couple_id).neq("user_id", data.user.id)) as any[];
    let sent = 0;
    for (const p of partners) sent += await send(p.user_id, (ms) => `${me.name} ${MESSAGES[type][ms ? 1 : 0]}`);
    return reply({ sent });
  } catch (e: any) {
    console.error(e?.message || e);
    return reply({ error: "failed" }, 500);
  }
});
