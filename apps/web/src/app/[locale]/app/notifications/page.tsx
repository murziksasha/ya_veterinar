import { NotificationsScreen } from "@/screens/notifications";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navNotifications");

export default function Page() {
  return <NotificationsScreen />;
}
