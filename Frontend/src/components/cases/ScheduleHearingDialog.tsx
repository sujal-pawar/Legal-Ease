import { useState } from "react";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { meetingService, type Hearing } from "@/services/meeting";

interface ScheduleHearingDialogProps {
  caseId: string;
  caseNumber: string;
  onScheduled: (hearing: Hearing) => void;
}

const DURATIONS = [30, 45, 60, 90, 120];

/** Judge-only: schedule an online hearing. Lawyer and litigant are taken from the case and emailed. */
export function ScheduleHearingDialog({ caseId, caseNumber, onScheduled }: ScheduleHearingDialogProps) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:30");
  const [duration, setDuration] = useState(60);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  const today = new Date().toISOString().slice(0, 10);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Build the date-time in the judge's own time zone, then send it as an exact instant
    const scheduledAt = new Date(`${date}T${time}`);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now()) {
      toast.error("Pick a date and time in the future");
      return;
    }
    try {
      setSaving(true);
      const result = await meetingService.schedule({
        caseId,
        scheduledAt: scheduledAt.toISOString(),
        startTime: time,
        durationMinutes: duration,
        title: title.trim() || undefined,
      });
      const { sent, failed } = result.invitations;
      toast.success("Hearing scheduled", {
        description: [
          sent > 0 && `${sent} invitation${sent === 1 ? "" : "s"} emailed.`,
          failed > 0 && `${failed} email${failed === 1 ? "" : "s"} could not be sent.`,
          result.missingParticipants.length > 0 &&
            `No account for the ${result.missingParticipants.join(" or ")}, so they weren't invited.`,
        ].filter(Boolean).join(" "),
        duration: 8000,
      });
      onScheduled(result.meeting);
      setOpen(false);
      setDate("");
      setTitle("");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not schedule the hearing");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="flex items-center gap-2">
          <CalendarPlus className="h-4 w-4" /> Schedule hearing
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Schedule online hearing</DialogTitle>
            <DialogDescription>
              Case {caseNumber}. The lawyer and litigant on this case will get an email with the link.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="hearing-date">Date</Label>
                <Input id="hearing-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="hearing-time">Time</Label>
                <Input id="hearing-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="hearing-duration">Duration</Label>
              <select
                id="hearing-duration"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              >
                {DURATIONS.map((d) => <option key={d} value={d}>{d} minutes</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="hearing-title">Title (optional)</Label>
              <Input id="hearing-title" placeholder={`Hearing: ${caseNumber}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !date}>{saving ? "Scheduling…" : "Schedule"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
