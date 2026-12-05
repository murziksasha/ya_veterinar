import { StaffScreen } from "@/screens/staff";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navStaff");

export default function Page() {
  return <StaffScreen />;
}
