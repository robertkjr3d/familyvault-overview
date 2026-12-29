import { supabase } from "@/integrations/supabase/client";

export const OPEN_FEEDBACK_EVENT = "fh-open-feedback";
export function openFeedback() {
  window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT));
}

export const HEARD_FROM = [
  "Google",
  "Friend or family",
  "Adviser",
  "Social media",
  "AI chat",
  "Other",
];

// Remembered on the account (not the browser), so each person is asked once on any device.
type Asked = "heard_answered" | "exit_asked";
export async function wasAsked(key: Asked) {
  const { data } = await supabase.auth.getSession();
  return !data.session || data.session.user.user_metadata?.[key] === true;
}
export async function markAsked(key: Asked) {
  const { error } = await supabase.auth.updateUser({ data: { [key]: true } });
  return !error;
}

// Insert only: nobody can read this table from the app (see supabase/add-feedback.sql).
export async function sendFeedback(row: { heard_from?: string; message?: string }) {
  // The generated types do not know this table yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("feedback").insert(row);
  if (error) return false;
  if (row.heard_from) void markAsked("heard_answered");
  if (row.message) void markAsked("exit_asked");
  return true;
}
