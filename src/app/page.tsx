import { KioskApp } from "@/components/KioskApp";
import { getPublicConfig } from "@/lib/server/settings";

import { stationUpdateOnStartup } from "@/lib/server/stations";

export const dynamic = "force-dynamic";

export default async function Home() {
  const config = await getPublicConfig();
  return <KioskApp initialConfig={config} updateOnStartup={stationUpdateOnStartup()} />;
}
