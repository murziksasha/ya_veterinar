import { InventoryScreen } from "@/screens/inventory";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navInventory");

export default function Page() {
  return <InventoryScreen />;
}
