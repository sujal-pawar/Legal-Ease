import { useRef, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Gavel, Lock, StickyNote, Tag, Trash2, Upload } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cases } from "@/services/api";
import { DISPOSAL_OUTCOMES } from "@/lib/caseStatus";

interface JudgeCasePanelProps {
  caseId: string;
  /** The case as returned by the API (the assigned judge also gets judgeNotes and tags) */
  raw: any;
  /** Called with the updated case after an action */
  onUpdated: (raw: any) => void;
  /** Keeps notes/tags in the page's copy of the case, so they survive the panel re-rendering */
  onPatch: (fields: { judgeNotes?: any[]; tags?: string[] }) => void;
}

const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const ACTIVE = ["approved", "processing"];

/** Assigned judge only: next hearing, dispose, judgment, private notes and tags. */
export function JudgeCasePanel({ caseId, raw, onUpdated, onPatch }: JudgeCasePanelProps) {
  const status: string = raw.status;
  const [dialog, setDialog] = useState<"hearing" | "dispose" | null>(null);
  const [busy, setBusy] = useState(false);

  // Next hearing form
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:30");
  const [mode, setMode] = useState<"online" | "offline">(raw.hearingType === "offline" ? "offline" : "online");
  const [duration, setDuration] = useState(60);
  const [note, setNote] = useState("");
  const [lastOutcome, setLastOutcome] = useState("Adjourned");
  const [lastSummary, setLastSummary] = useState("");
  // A hearing already held must be recorded when the next date is fixed
  const previousHeld = raw.nextHearing?.date && new Date(raw.nextHearing.date).getTime() <= Date.now();

  // Dispose form
  const [outcome, setOutcome] = useState("");
  const [disposalSummary, setDisposalSummary] = useState("");

  // Notes and tags
  const [notes, setNotes] = useState<any[]>(raw.judgeNotes ?? []);
  const [newNote, setNewNote] = useState("");
  const [tagText, setTagText] = useState((raw.tags ?? []).join(", "));
  const fileRef = useRef<HTMLInputElement>(null);

  const act = async (fn: () => Promise<any>, success: string) => {
    try {
      setBusy(true);
      const updated = await fn();
      toast.success(success);
      setDialog(null);
      if (updated && updated._id) onUpdated(updated);
      return updated;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const submitHearing = (e: React.FormEvent) => {
    e.preventDefault();
    const when = new Date(`${date}T${time}`);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) {
      toast.error("Pick a date and time in the future");
      return;
    }
    act(() => cases.setNextHearing(caseId, {
      date: when.toISOString(),
      hearingType: mode,
      durationMinutes: duration,
      note: note.trim() || undefined,
      ...(previousHeld && { lastOutcome: lastOutcome.trim() || "Adjourned", lastSummary: lastSummary.trim() || undefined }),
    }), mode === "online" ? "Hearing fixed. Invitations sent." : "Hearing fixed. The parties have been emailed.")
      .then((updated) => { if (updated) { setDate(""); setNote(""); setLastSummary(""); } });
  };

  const submitDispose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcome) return;
    act(() => cases.dispose(caseId, { outcome, summary: disposalSummary.trim() || undefined }), "Case disposed");
  };

  const uploadJudgment = async (file?: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error("Files must be smaller than 10 MB"); return; }
    await act(() => cases.uploadJudgment(caseId, file), "Judgment uploaded. The parties have been notified.");
    if (fileRef.current) fileRef.current.value = "";
  };

  const addNote = async () => {
    const text = newNote.trim();
    if (!text) return;
    try {
      const updated = await cases.addNote(caseId, text);
      setNotes(updated);
      onPatch({ judgeNotes: updated });
      setNewNote("");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not save the note");
    }
  };

  const deleteNote = async (noteId: string) => {
    try {
      const updated = await cases.deleteNote(caseId, noteId);
      setNotes(updated);
      onPatch({ judgeNotes: updated });
    } catch {
      toast.error("Could not delete the note");
    }
  };

  const saveTags = async () => {
    const tags = tagText.split(",").map((t) => t.trim()).filter(Boolean);
    try {
      const saved = await cases.setTags(caseId, tags);
      setTagText(saved.join(", "));
      onPatch({ tags: saved });
      toast.success("Tags saved");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not save tags");
    }
  };

  return (
    <Card className="border-primary/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Gavel className="h-5 w-5" /> Judge's actions</CardTitle>
        <CardDescription>Only you, as the assigned judge, see this panel.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap gap-2">
          {ACTIVE.includes(status) && (
            <>
              <Button onClick={() => setDialog("hearing")}><CalendarClock className="h-4 w-4 mr-1" />{raw.nextHearing?.date ? "Fix next hearing" : "Fix first hearing"}</Button>
              <Button variant="outline" onClick={() => setDialog("dispose")}>Dispose case</Button>
            </>
          )}
          {[...ACTIVE, "disposed"].includes(status) && (
            <>
              <input ref={fileRef} type="file" className="hidden" accept=".pdf,.docx,.jpg,.jpeg,.png" onChange={(e) => uploadJudgment(e.target.files?.[0])} />
              <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload className="h-4 w-4 mr-1" />{raw.judgment?.publicId ? "Replace judgment" : "Upload judgment"}
              </Button>
            </>
          )}
          {status === "pending" && <p className="text-sm text-muted-foreground">Accept the case first to fix hearings.</p>}
        </div>

        <div className="space-y-2">
          <Label className="flex items-center gap-1"><StickyNote className="h-4 w-4" />Private notes <Lock className="h-3 w-3 text-muted-foreground" /></Label>
          {notes.length > 0 && (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n._id} className="flex items-start justify-between gap-2 rounded-md border p-2 text-sm">
                  <div>
                    <p className="whitespace-pre-wrap">{n.text}</p>
                    <p className="text-xs text-muted-foreground">{new Date(n.createdAt).toLocaleString()}</p>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="Delete note" onClick={() => deleteNote(n._id)}><Trash2 className="h-4 w-4" /></Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 items-end">
            <Textarea rows={2} maxLength={2000} value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Only you can see these notes" aria-label="New note" />
            <Button variant="outline" onClick={addNote} disabled={!newNote.trim()}>Add</Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="jcp-tags" className="flex items-center gap-1"><Tag className="h-4 w-4" />Tags <Lock className="h-3 w-3 text-muted-foreground" /></Label>
          <div className="flex gap-2">
            <Input id="jcp-tags" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="urgent, needs evidence" />
            <Button variant="outline" onClick={saveTags}>Save</Button>
          </div>
          <p className="text-xs text-muted-foreground">Comma-separated, up to 10. Filter by tag on the Cases page.</p>
        </div>
      </CardContent>

      <Dialog open={dialog === "hearing"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submitHearing} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{raw.nextHearing?.date ? "Fix the next hearing" : "Fix the first hearing"}</DialogTitle>
              <DialogDescription>The lawyer and litigant are emailed. Online hearings get a video link.</DialogDescription>
            </DialogHeader>
            {previousHeld && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">Record the hearing of {new Date(raw.nextHearing.date).toLocaleDateString()}</p>
                <Input aria-label="Outcome" value={lastOutcome} onChange={(e) => setLastOutcome(e.target.value)} maxLength={100} placeholder="Outcome, e.g. Arguments heard" />
                <Textarea aria-label="Summary" rows={2} value={lastSummary} onChange={(e) => setLastSummary(e.target.value)} maxLength={2000} placeholder="Short summary (optional)" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2"><Label htmlFor="jcp-date">Date</Label><Input id="jcp-date" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} required /></div>
              <div className="space-y-2"><Label htmlFor="jcp-time">Time</Label><Input id="jcp-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="jcp-mode">Hearing</Label>
                <select id="jcp-mode" className={selectClass} value={mode} onChange={(e) => setMode(e.target.value as "online" | "offline")}>
                  <option value="online">Online (video)</option>
                  <option value="offline">In court</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="jcp-duration">Duration</Label>
                <select id="jcp-duration" className={selectClass} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {[30, 45, 60, 90, 120].map((d) => <option key={d} value={d}>{d} minutes</option>)}
                </select>
              </div>
            </div>
            <div className="space-y-2"><Label htmlFor="jcp-note">Note to the parties (optional)</Label><Textarea id="jcp-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bring the original sale deed" /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
              <Button type="submit" disabled={busy || !date}>{busy ? "Saving…" : "Fix hearing"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "dispose"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submitDispose} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Dispose of this case</DialogTitle>
              <DialogDescription>This closes the case and cancels any upcoming hearings. The parties are emailed.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label>Outcome</Label>
              <div className="flex flex-wrap gap-2">
                {DISPOSAL_OUTCOMES.map((o) => (
                  <Button key={o.value} type="button" size="sm" variant={outcome === o.value ? "default" : "outline"} aria-pressed={outcome === o.value} onClick={() => setOutcome(o.value)}>{o.label}</Button>
                ))}
              </div>
            </div>
            <div className="space-y-2"><Label htmlFor="jcp-dsum">Summary (optional)</Label><Textarea id="jcp-dsum" rows={3} maxLength={2000} value={disposalSummary} onChange={(e) => setDisposalSummary(e.target.value)} /></div>
            {!raw.judgment?.publicId && <p className="text-xs text-muted-foreground">You can upload the judgment afterwards.</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={busy || !outcome}>{busy ? "Saving…" : "Dispose case"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
