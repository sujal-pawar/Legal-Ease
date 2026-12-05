import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Gavel } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cases, users, type UserSummary } from "@/services/api";

interface UnassignedCase {
  _id: string;
  caseNumber?: string;
  filingDate?: string;
  litigant?: { name?: string };
  case?: { caseType?: string; subject?: string; causeAgainstWhom?: string };
}

/** Admin queue: cases with no judge yet, each with a judge picker. */
export function AdminCaseAssignment() {
  const [queue, setQueue] = useState<UnassignedCase[]>([]);
  const [judges, setJudges] = useState<UserSummary[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [caseData, judgeList] = await Promise.all([
        cases.getCases({ assigned: false, limit: 50 }),
        users.list({ role: "judge", status: "active" }),
      ]);
      setQueue(caseData.eFiledCases ?? []);
      setJudges(judgeList);
    } catch {
      toast.error("Could not load the unassigned cases");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const assign = async (caseId: string) => {
    const judgeId = selected[caseId];
    if (!judgeId) return;
    try {
      setSavingId(caseId);
      await cases.assignJudge(caseId, judgeId);
      toast.success("Judge assigned");
      setQueue((q) => q.filter((c) => c._id !== caseId));
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Could not assign the judge");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel className="h-5 w-5" /> Cases waiting for a judge
          {!loading && <span className="text-sm font-normal text-muted-foreground">({queue.length})</span>}
        </CardTitle>
        <CardDescription>New filings appear here until you assign a judge. Judges only see cases assigned to them.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No cases are waiting for a judge.</p>
        ) : judges.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are {queue.length} cases waiting, but no active judges yet. Approve a judge account first.
          </p>
        ) : (
          <ul className="divide-y">
            {queue.map((c) => (
              <li key={c._id} className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <Link to={`/cases/${c._id}`} className="font-medium hover:underline">
                    {c.caseNumber ?? "New case"}: {c.litigant?.name ?? "Unknown"} vs {c.case?.causeAgainstWhom ?? "—"}
                  </Link>
                  <p className="text-sm text-muted-foreground truncate">
                    {c.case?.caseType}
                    {c.filingDate && ` · filed ${new Date(c.filingDate).toLocaleDateString()}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={selected[c._id] ?? ""}
                    onValueChange={(v) => setSelected((s) => ({ ...s, [c._id]: v }))}
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Choose a judge" />
                    </SelectTrigger>
                    <SelectContent>
                      {judges.map((j) => (
                        <SelectItem key={j._id} value={j._id}>
                          {j.fullName}
                          {j.profile?.courtId ? ` (${j.profile.courtId})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" disabled={!selected[c._id] || savingId === c._id} onClick={() => assign(c._id)}>
                    {savingId === c._id ? "Assigning…" : "Assign"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
