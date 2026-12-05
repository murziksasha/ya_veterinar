import { PatientCardScreen } from "@/screens/patient-card";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("patient");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PatientCardScreen id={id} />;
}
