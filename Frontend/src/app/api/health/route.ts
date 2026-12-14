import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { warmMedicinesDatabase } from "@/lib/medicine-index";

export const dynamic = "force-dynamic";

export async function GET() {
  setImmediate(() => {
    try {
      warmMedicinesDatabase();
    } catch {}
  });
  let dbStatus: "connected" | "unavailable" | "not_configured" = "not_configured";

  if (process.env.DATABASE_URL) {
    try {
      await withDbTimeout(prisma.$queryRaw`SELECT 1`, 1200);
      dbStatus = "connected";
    } catch {
      dbStatus = "unavailable";
    }
  }

  const ready = dbStatus === "connected";
  return NextResponse.json({
    status: ready ? "healthy" : "degraded",
    service: "oxpecker-ai-web",
    timestamp: new Date().toISOString(),
    services: {
      frontend: "up",
      database: dbStatus,
      backendApiUrl: process.env.NEXT_PUBLIC_API_URL || "https://oxpecker-api.azurewebsites.net",
    },
  }, { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
