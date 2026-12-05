import { InvoicesScreen } from "@/screens/invoices";
import { pageMeta } from "@/lib/meta";

export const generateMetadata = pageMeta("navInvoices");

export default function Page() {
  return <InvoicesScreen />;
}
