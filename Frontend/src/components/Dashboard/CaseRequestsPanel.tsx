import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Inbox, Send } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { caseRequests, REQUEST_STATUS_LABELS, type CaseRequest } from "@/services/caseRequests";
import { useCategories } from "@/services/meta";

const statusVariant = (s: CaseRequest["status"]) =>
  s === "accepted" ? "default" : s === "pending" ? "secondary" : "outline";

const otherName = (party: CaseRequest["lawyer"]) => (typeof party === "object" ? party.fullName : "Unknown");

/**
 * Litigant: "My lawyer requests" with Withdraw.
 * Lawyer: "Incoming case requests" with Accept (opens the draft filing) and Decline.
 */
export function CaseRequestsPanel({ role }: { role: "litigant" | "lawyer" }) {
  const navigate = useNavigate();
  const { labelFor } = useCategories();
  const [requests, setRequests] = useState<CaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declining, setDeclining] = useState<CaseRequest | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      setRequests(await caseRequests.list());
    } catch {
      toast.error("Could not load case requests");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (id: string, action: () => Promise<unknown>, success: string) => {
    try {
      setBusyId(id);
      await action();
      toast.success(success);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Something went wrong");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const accept = async (r: CaseRequest) => {
    try {
      setBusyId(r._id);
      const { caseId } = await caseRequests.accept(r._id);
      toast.success("Request accepted", { description: "Complete the filing details to file the case." });
      navigate(`/filecase?caseId=${caseId}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not accept the request");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const isLawyer = role === "lawyer";
  // Lawyers mostly care about requests waiting for them; show the rest below
  const sorted = [...requests].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {isLawyer ? <Inbox className="h-5 w-5" /> : <Send className="h-5 w-5" />}
          {isLawyer ? "Incoming case requests" : "My lawyer requests"}
          {!loading && isLawyer && (
            <span className="text-sm font-normal text-muted-foreground">({requests.filter((r) => r.status === "pending").length} waiting)</span>
          )}
        </CardTitle>
        <CardDescription>
          {isLawyer
            ? "Litigants who chose you. Accepting creates a draft case for you to complete and file."
            : <>Requests you've sent. <Link className="underline" to="/find-lawyer">Find a lawyer</Link></>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">{isLawyer ? "No requests yet." : "You haven't asked a lawyer yet."}</p>
        ) : (
          <ul className="divide-y">
            {sorted.slice(0, 10).map((r) => (
              <li key={r._id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">
                    {isLawyer ? otherName(r.litigant) : otherName(r.lawyer)}
                    <span className="text-sm font-normal text-muted-foreground">
                      {" · "}{labelFor(r.category)}{r.subType ? ` (${r.subType})` : ""} · {r.district}, {r.state}
                    </span>
                  </div>
                  <Badge variant={statusVariant(r.status)}>{REQUEST_STATUS_LABELS[r.status]}</Badge>
                </div>
                <p className="text-sm whitespace-pre-line line-clamp-3">{r.summary}</p>
                {r.message && <p className="text-sm text-muted-foreground italic">"{r.message}"</p>}
                {r.status === "declined" && r.declineReason && (
                  <p className="text-sm text-muted-foreground">Reason: {r.declineReason}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>Sent {new Date(r.createdAt).toLocaleDateString()}</span>
                  {r.status === "pending" && <span>· expires {new Date(r.expiresAt).toLocaleDateString()}</span>}
                </div>
                <div className="flex gap-2">
                  {isLawyer && r.status === "pending" && (
                    <>
                      <Button size="sm" disabled={busyId === r._id} onClick={() => accept(r)}>Accept</Button>
                      <Button size="sm" variant="outline" disabled={busyId === r._id} onClick={() => { setDeclining(r); setReason(""); }}>Decline</Button>
                    </>
                  )}
                  {!isLawyer && r.status === "pending" && (
                    <Button size="sm" variant="outline" disabled={busyId === r._id}
                      onClick={() => run(r._id, () => caseRequests.withdraw(r._id), "Request withdrawn")}>Withdraw</Button>
                  )}
                  {r.status === "accepted" && r.efiledCase && (
                    <Button size="sm" variant="outline" asChild>
                      <Link to={isLawyer ? `/filecase?caseId=${r.efiledCase}` : `/cases/${r.efiledCase}`}>
                        {isLawyer ? "Open draft" : "Open case"}
                      </Link>
                    </Button>
                  )}
                  {!isLawyer && ["declined", "expired"].includes(r.status) && (
                    <Button size="sm" variant="outline" asChild><Link to="/find-lawyer">Ask another lawyer</Link></Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={!!declining} onOpenChange={(o) => !o && setDeclining(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Decline this request?</DialogTitle>
            <DialogDescription>The litigant will be told so they can ask another lawyer.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} maxLength={500} placeholder="Reason (optional), e.g. conflict of interest" value={reason} onChange={(e) => setReason(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeclining(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!declining || busyId === declining._id} onClick={async () => {
              const r = declining!;
              setDeclining(null);
              await run(r._id, () => caseRequests.decline(r._id, reason.trim() || undefined), "Request declined");
            }}>Decline</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
