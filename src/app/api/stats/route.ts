import { checkManagementRequest } from "@/lib/server/guard";
import { getStats } from "@/lib/server/activity";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const check = await checkManagementRequest(req);
  if (!check.ok) {
    return Response.json({ error: check.error }, { status: check.status });
  }
  try {
    const stats = await getStats();
    return Response.json(req.headers.has("x-station-pin") ? { ...stats, recent: [] } : stats);
  } catch (err) {
    console.error("[stats] failed:", err);
    return Response.json({ error: "טעינת הסטטיסטיקה נכשלה" }, { status: 500 });
  }
}
