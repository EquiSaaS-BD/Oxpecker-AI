import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { isAzureSpeechConfigured } from "@/lib/voice/azure-speech";
import { geminiTtsModel, geminiTtsVoice, isGeminiTtsConfigured } from "@/lib/voice/gemini-speech";
import { preferredTtsProvider, ttsProviderOrder } from "@/lib/voice/tts-provider";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";

export const dynamic = "force-dynamic";

/**
 * GET /api/ai/voice/health — pre-flight check for the voice flow.
 *
 * Returns booleans and counts ONLY: no keys, no doctor names, no patient data.
 * It exists because every failure this flow had was silent — an empty doctor
 * list, a missing column and an unconfigured voice all looked identical from
 * the outside ("the assistant says it found nobody"). Each one is now a field.
 *
 * Behind the voice feature flag, like the rest of the feature.
 */
export async function GET() {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let dbReachable = false;
  let genderColumnExists = false;
  let doctorCount = 0;
  let activeDoctorCount = 0;

  try {
    // Ask the database itself, rather than trusting the Prisma schema: the
    // schema can be ahead of the deployed database (it was, for `gender`).
    const cols = await withDbTimeout(
      prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'Doctor' AND column_name = 'gender'`
      ),
      // MEASURED: a cold connection to this database takes ~3.6 s (the server is
      // in eastasia, the app in India South Central). A 2.5 s budget reported a
      // healthy database as unreachable.
      8000
    );
    genderColumnExists = Array.isArray(cols) && cols.length > 0;
    doctorCount = await prisma.doctor.count();
    activeDoctorCount = await prisma.doctor.count({ where: { isActive: true } });
    dbReachable = true;
  } catch (err) {
    console.error(
      `[Oxpecker Voice] health: database check failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return NextResponse.json(
    {
      dbReachable,
      genderColumnExists,
      doctorCount,
      activeDoctorCount,
      azureSpeechConfigured: isAzureSpeechConfigured(),
      geminiTtsConfigured: isGeminiTtsConfigured(),
      // Which engine speaks first, and which engines are actually available.
      // A free-tier quota (HTTP 429) shows up in the provider log, not here.
      ttsProvider: preferredTtsProvider(),
      ttsProviders: ttsProviderOrder(),
      geminiTtsModel: geminiTtsModel(),
      geminiTtsVoice: geminiTtsVoice(),
      flagOn: true,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
