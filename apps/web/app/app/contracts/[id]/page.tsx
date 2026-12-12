import { Overview } from "@/components/app/Overview";
import { viewOr404 } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Overview v={await viewOr404(id)} />;
}
