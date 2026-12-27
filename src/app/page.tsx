import { KioskApp } from "@/components/KioskApp";
import { getPublicConfig } from "@/lib/server/settings";

import { stationUpdateOnStartup } from "@/lib/server/stations";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ startupUpdate?: string }> }) {
  const [config, params] = await Promise.all([getPublicConfig(), searchParams]);
  return <KioskApp initialConfig={config} updateOnStartup={stationUpdateOnStartup()} startupUpdateReady={params.startupUpdate === "1"} />;
}
