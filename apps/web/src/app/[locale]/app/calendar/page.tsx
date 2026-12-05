import { CalendarScreen } from "@/screens/calendar";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navCalendar");

export default function Page() {
  return <CalendarScreen />;
}
