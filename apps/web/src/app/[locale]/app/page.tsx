import { DashboardScreen } from "@/screens/dashboard";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navDashboard");

export default function Page() {
  return <DashboardScreen />;
}
