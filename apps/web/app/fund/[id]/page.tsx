import { redirect } from "next/navigation";

/** The page a Blink link points at. Browsers without Blink support land on the contract's payouts. */
export default async function Fund({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/app/contracts/${encodeURIComponent(id)}/payouts`);
}
