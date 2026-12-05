import { ClientsScreen } from "@/screens/clients";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navClients");

export default function Page() {
  return <ClientsScreen />;
}
