"use server";

import { subscribeEmail } from "@/lib/marketing";

export async function subscribeToNewsletter(email: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await subscribeEmail(email);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}
