import { get } from "@vercel/blob";
import { db } from "../lib/db";
import { projects } from "../drizzle/schema";
import { parseCanvasSnapshot } from "../lib/canvas-snapshot-schema";

async function audit() {
  const rows = await db.select({ id: projects.id, path: projects.canvasJsonPath }).from(projects);
  let checked = 0, invalid = 0, unavailable = 0;
  const invalidProjects: string[] = [];
  for (const row of rows) {
    if (!row.path) continue;
    try {
      const result = await get(row.path, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) { unavailable++; continue; }
      const text = await new Response(result.stream).text();
      checked++;
      try {
        const parsed = parseCanvasSnapshot(JSON.parse(text));
        if (!parsed.success) {
          invalid++;
          if (invalidProjects.length < 8) invalidProjects.push(row.id);
        }
      } catch {
        invalid++;
        if (invalidProjects.length < 8) invalidProjects.push(row.id);
      }
    } catch { unavailable++; }
  }
  console.info(JSON.stringify({ checked, invalid, unavailable, invalidProjects }));
  if (invalid || unavailable) process.exitCode = 1;
}

audit().catch(() => { console.error("Canvas audit unavailable"); process.exitCode = 1; })
  .finally(() => db.$client.end());
