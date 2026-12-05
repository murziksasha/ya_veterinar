import { VaccinationsScreen } from "@/screens/vaccinations";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navVaccinations");

export default function Page() {
  return <VaccinationsScreen />;
}
