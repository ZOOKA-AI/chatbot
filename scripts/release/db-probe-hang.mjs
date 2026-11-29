// Read-only: do parameterized queries hang through the pooler? Compares postgres.js
// prepare:false (Parse+Describe+Flush, then Bind/Execute) with prepare:true. SELECTs only;
// prints counts and the connection kind (port, pooler or not), never the URL or values.
import postgres from "postgres";
const url = new URL(process.env.DATABASE_URL);
console.log(`== probe target: port=${url.port || 5432} pooler=${url.hostname.includes("pooler")}`);
const N = Number(process.env.PROBE_N || 300);
const LIMIT_MS = 5000;
async function run(label, options) {
  const sql = postgres(process.env.DATABASE_URL, { max: 3, connect_timeout: 10, ...options });
  let ok = 0, hung = 0, failed = 0;
  const slow = [];
  try {
    const one = async (i) => {
      const t = Date.now();
      let timer;
      try {
        await Promise.race([
          sql`select count(*)::int as n from "OrganizationMember" where "organizationId" = ${"00000000-0000-0000-0000-000000000000"} and ${i}::int >= 0`,
          new Promise((_, r) => { timer = setTimeout(() => r(new Error("hung")), LIMIT_MS); }),
        ]);
        ok++;
        const ms = Date.now() - t;
        if (ms > 1000) slow.push(ms);
      } catch (e) {
        e.message === "hung" ? hung++ : failed++;
      } finally { clearTimeout(timer); }
    };
    for (let i = 0; i < N; i += 10) await Promise.all(Array.from({ length: 10 }, (_, k) => one(i + k)));
  } finally {
    await Promise.race([sql.end({ timeout: 2 }), new Promise((r) => setTimeout(r, 4000))]);
  }
  console.log(`== ${label}: ok=${ok} hung>${LIMIT_MS}ms=${hung} failed=${failed} slow>1s=${slow.length}`);
}
await run("prepare:false", { prepare: false });
await run("prepare:true", { prepare: true });
process.exit(0);
