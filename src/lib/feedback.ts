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

const HEARD_KEY = "fh_heard_from";
export function hasAnsweredHeardFrom() {
  try {
    return localStorage.getItem(HEARD_KEY) === "1";
  } catch {
    return false;
  }
}

// Insert only: nobody can read this table from the app (see supabase/add-feedback.sql).
export async function sendFeedback(row: { heard_from?: string; message?: string }) {
  // The generated types do not know this table yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("feedback").insert(row);
  if (error) return false;
  if (row.heard_from) {
    try {
      localStorage.setItem(HEARD_KEY, "1");
    } catch {
      /* private mode: ask again next time */
    }
  }
  return true;
}
