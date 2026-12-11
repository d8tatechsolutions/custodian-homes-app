import type { ClientSession } from "mongoose";
import mongoose from "mongoose";

/** Runs database writes that must all happen or none (pass `session` to each one). */
export async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return (await mongoose.connection.transaction(work)) as T;
}
