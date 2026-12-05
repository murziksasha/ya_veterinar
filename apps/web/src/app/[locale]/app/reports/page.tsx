import { ReportsScreen } from "@/screens/reports";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navReports");

export default function Page() {
  return <ReportsScreen />;
}
