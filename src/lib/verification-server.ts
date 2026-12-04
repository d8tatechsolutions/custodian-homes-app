import { connectToDatabase } from "@/lib/mongoose";
import { canPublish } from "@/lib/verification";
import { User } from "@/models/User";

/** Server check: may this owner account's listings go public? (decision 2026-12-03) */
export async function ownerCanPublish(ownerId: string): Promise<boolean> {
  if (!ownerId) return false;
  await connectToDatabase();
  const owner = (await User.findById(ownerId).select("role verification.status").lean()) as {
    role?: string;
    verification?: { status?: string };
  } | null;
  return owner ? canPublish(owner) : false;
}
