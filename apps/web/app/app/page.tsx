import { redirect } from "next/navigation";
import { getView } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AppHome() {
  const v = await getView();
  redirect(`/app/contracts/${v.contract.id}`);
}
