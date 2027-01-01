import { supabase } from "@/integrations/supabase/client";
import { isGuestUser } from "@/lib/guest";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { HeardFromChips } from "@/components/HeardFromChips";
import { OPEN_FEEDBACK_EVENT, markAsked, sendFeedback, wasAsked } from "@/lib/feedback";

// Opened by the feedback button, or once per account when a mouse leaves through the top of the
// window ("before you go"). Phones have no mouse, so they only get the button.
export function FeedbackBox() {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [message, setMessage] = useState("");
  const [heard, setHeard] = useState("");
  const [busy, setBusy] = useState(false);
  const [askHeard, setAskHeard] = useState(false);
  const [guest, setGuest] = useState(false);

  useEffect(() => {
    if (!open) return;
    void wasAsked("heard_answered").then((asked) => setAskHeard(!asked));
    // A sample-family guest has no email, so a reply cannot be promised.
    void supabase.auth.getSession().then(({ data }) => setGuest(isGuestUser(data.session?.user)));
  }, [open]);

  useEffect(() => {
    const show = () => {
      setLeaving(false);
      setOpen(true);
    };
    const loadedAt = Date.now();
    let checking = false;
    const busyScreen = () =>
      document.querySelector('[role="dialog"], .driver-popover, .fixed.inset-0');
    const onLeave = async (e: MouseEvent) => {
      if (checking || e.clientY > 0 || Date.now() - loadedAt < 30_000) return;
      if (!window.matchMedia("(pointer: fine)").matches) return;
      // Never on top of a form, the setup screen or the tour.
      if (busyScreen()) return;
      checking = true;
      // Saved to the account first: if that fails, stay quiet rather than risk asking again.
      if (!(await wasAsked("exit_asked")) && (await markAsked("exit_asked")) && !busyScreen()) {
        setLeaving(true);
        setOpen(true);
      }
      checking = false;
    };
    window.addEventListener(OPEN_FEEDBACK_EVENT, show);
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener(OPEN_FEEDBACK_EVENT, show);
      document.documentElement.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  async function send() {
    setBusy(true);
    const ok = await sendFeedback({
      message: message.trim() || undefined,
      heard_from: heard || undefined,
    });
    setBusy(false);
    if (!ok) {
      toast.error("That did not send. Please try again.", { duration: 5000 });
      return;
    }
    setMessage("");
    setHeard("");
    setOpen(false);
    toast.success("Thank you very much for your valuable feedback. We appreciate it!", {
      duration: 5000,
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{leaving ? "Before you go…" : "Feedback"}</DialogTitle>
          <DialogDescription>What did you like, and what could be better?</DialogDescription>
        </DialogHeader>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={1000}
          rows={4}
          aria-label="Your feedback"
          className="w-full rounded-lg border border-border bg-background p-2 text-base sm:text-sm"
        />
        {askHeard && <HeardFromChips value={heard} onPick={setHeard} />}
        <button
          type="button"
          onClick={send}
          disabled={busy || (!message.trim() && !heard)}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          Send
        </button>
        <p className="text-[11px] text-muted-foreground">
          {guest
            ? "Add your email if you would like a reply."
            : "Sent with your account so we can reply."}
        </p>
      </DialogContent>
    </Dialog>
  );
}
