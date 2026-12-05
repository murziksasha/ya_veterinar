import { PatientsScreen } from "@/screens/patients";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navPatients");

export default function Page() {
  return <PatientsScreen />;
}
