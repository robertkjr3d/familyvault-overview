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
import { OPEN_FEEDBACK_EVENT, hasAnsweredHeardFrom, sendFeedback } from "@/lib/feedback";

const ASKED_KEY = "fh_exit_asked";

// Opened by the feedback button, or once per browser when a mouse leaves through the top of the
// window ("before you go"). Phones have no mouse, so they only get the button.
export function FeedbackBox() {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [message, setMessage] = useState("");
  const [heard, setHeard] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const show = () => {
      setLeaving(false);
      setOpen(true);
    };
    const loadedAt = Date.now();
    const onLeave = (e: MouseEvent) => {
      if (e.clientY > 0 || Date.now() - loadedAt < 30_000) return;
      if (!window.matchMedia("(pointer: fine)").matches) return;
      // Never on top of a form, the setup screen or the tour.
      if (document.querySelector('[role="dialog"], .driver-popover')) return;
      try {
        if (localStorage.getItem(ASKED_KEY)) return;
        localStorage.setItem(ASKED_KEY, "1");
      } catch {
        return;
      }
      setLeaving(true);
      setOpen(true);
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
    toast.success("Thank you. We read every message.", { duration: 4000 });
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
        {!hasAnsweredHeardFrom() && <HeardFromChips value={heard} onPick={setHeard} />}
        <button
          type="button"
          onClick={send}
          disabled={busy || (!message.trim() && !heard)}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          Send
        </button>
        <p className="text-[11px] text-muted-foreground">Sent with your account so we can reply.</p>
      </DialogContent>
    </Dialog>
  );
}
