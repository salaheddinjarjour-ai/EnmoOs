// Read-only progress of recent campaigns: tasks, takes, posts.
import pg from "/srv/enmo/current/node_modules/.pnpm/node_modules/pg/lib/index.js";
const url = new URL(process.env.DATABASE_URL);
const schema = url.searchParams.get("schema") ?? "public";
url.searchParams.delete("schema");
url.searchParams.delete("sslmode");
const client = new pg.Client({
  connectionString: url.toString(),
  ssl: { rejectUnauthorized: false },
});
await client.connect();
await client.query(`set search_path to "${schema}"`);
const since = process.argv[2] ?? "2026-11-30T17:30:00Z";
const camps = await client.query(
  `select id, name, status from "Campaign" where "createdAt" > $1 order by "createdAt" desc limit 3`,
  [since],
);
for (const c of camps.rows) {
  console.log(`CAMPAIGN ${c.name} [${c.status}]`);
  const tasks = await client.query(
    `select t.agent, t.action, t.status, p.ref, t.error from "AgentTask" t join "TaskGraph" g on g.id = t."graphId" left join "Post" p on p.id = t."postId" where g."campaignId" = $1 order by t."createdAt"`,
    [c.id],
  );
  for (const t of tasks.rows)
    console.log(
      `  task ${t.ref ?? "-"} ${t.agent}.${t.action} ${t.status}${t.error ? " " + JSON.stringify(t.error).slice(0, 300) : ""}`,
    );
  const assets = await client.query(
    `select a."shotId", a.kind, a.status, a.version, a."providerModel", (a.review->>'score') as score, a."durationSec", left(a.prompt, 110) as prompt, a."updatedAt" from "Asset" a where a."campaignId" = $1 and a.role = 'SHOT' order by a."shotId", a.version`,
    [c.id],
  );
  for (const a of assets.rows)
    console.log(
      `  shot ${a.shotId} v${a.version} ${a.kind} ${a.status} score=${a.score ?? "-"} ${a.durationSec ?? ""} | ${a.prompt}`,
    );
  const posts = await client.query(`select ref, type, status from "Post" where "campaignId" = $1`, [
    c.id,
  ]);
  for (const p of posts.rows) console.log(`  post ${p.ref} ${p.type} ${p.status}`);
}
await client.end();
