import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { AppointmentError } from "@/lib/manager-appointments";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { User } from "@/models/User";

/** Owner accounts (owners, managers, developers) and the system administrator. */
export interface ManagementActor {
  userId: string;
  role: "admin" | "system-admin";
  accountType: string;
}

export async function managementActor(
  request: NextRequest,
): Promise<ManagementActor | NextResponse> {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "admin" && auth.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectToDatabase();
  const user = (await User.findById(auth.userId).select("accountType").lean()) as {
    accountType?: string;
  } | null;
  return { userId: auth.userId, role: auth.role, accountType: user?.accountType ?? "owner" };
}

export function appointmentErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof AppointmentError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { error: publicErrorMessage(error, fallback, [AppointmentError]) },
    { status: 500 },
  );
}
