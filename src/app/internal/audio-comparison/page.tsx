import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { speechRouteProfile } from "@/lib/translator/server/speechProvider";
import { azureFormat, azureMp3Formats } from "@/lib/translator/server/azureSpeechRest.mjs";
import AudioComparison from "./AudioComparison";

export const dynamic = "force-dynamic";

export default async function AudioComparisonPage() {
  const expectedUrl = process.env.AUDIO_COMPARISON_TEST_SUPABASE_URL;
  if (process.env.VERCEL_ENV !== "preview" || process.env.AUDIO_COMPARISON_ENABLED !== "true" ||
      !expectedUrl || process.env.NEXT_PUBLIC_SUPABASE_URL !== expectedUrl || process.env.SUPABASE_URL !== expectedUrl) notFound();
  const { data: { user } } = await (await supabaseServer()).auth.getUser();
  if (!user) redirect("/login?next=%2Finternal%2Faudio-comparison");
  if (!process.env.AUDIO_COMPARISON_TEST_EMAIL || user.email?.toLowerCase() !== process.env.AUDIO_COMPARISON_TEST_EMAIL.toLowerCase()) notFound();

  const de = speechRouteProfile("de"), sw = speechRouteProfile("sw");
  if (de.provider !== "azure" || sw.provider !== "azure" || !de.valid || !sw.valid ||
      de.format !== sw.format || (de.format !== azureFormat && de.format !== azureMp3Formats[0])) notFound();
  const deSlot = de.getVoice("alloy") === "de-DE-KatjaNeural" ? "alloy" : "marin";
  const swSlot = sw.getVoice("alloy") === "sw-TZ-DaudiNeural" ? "alloy" : "marin";
  if (de.getVoice(deSlot) !== "de-DE-KatjaNeural" || sw.getVoice(swSlot) !== "sw-TZ-DaudiNeural") notFound();
  return <AudioComparison owner={user.id} format={de.format} profiles={{ de: de.cacheProfile, sw: sw.cacheProfile }} slots={{ de: deSlot, sw: swSlot }} />;
}
