import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { UserCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { users, type UserSummary } from "@/services/api";

/** Admin queue: judge and lawyer signups waiting for approval. */
export function AdminUserApprovals() {
  const [pending, setPending] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setPending(await users.list({ status: "pending" }));
    } catch {
      toast.error("Could not load pending accounts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (u: UserSummary, approve: boolean) => {
    if (!approve && !window.confirm(`Reject ${u.fullName}'s ${u.role} account? They won't be able to log in.`)) {
      return;
    }
    try {
      setBusyId(u._id);
      await users.setStatus(u._id, approve ? "active" : "inactive");
      toast.success(approve ? `${u.fullName} approved` : `${u.fullName} rejected`);
      setPending((list) => list.filter((x) => x._id !== u._id));
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Could not update the account");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserCheck className="h-5 w-5" /> Accounts waiting for approval
          {!loading && <span className="text-sm font-normal text-muted-foreground">({pending.length})</span>}
        </CardTitle>
        <CardDescription>
          Check each bar enrolment number or court ID before approving. Approved lawyers can be found by litigants.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No accounts are waiting for approval.</p>
        ) : (
          <ul className="divide-y">
            {pending.map((u) => (
              <li key={u._id} className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{u.fullName}</span>
                    <Badge variant="secondary" className="capitalize">{u.role}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground break-all">{u.email}</p>
                  <p className="text-sm">
                    {u.role === "lawyer" && <>Bar no. <strong>{u.profile?.barNumber || "not given"}</strong></>}
                    {u.role === "judge" && <>Court ID <strong>{u.profile?.courtId || "not given"}</strong></>}
                    {u.createdAt && (
                      <span className="text-muted-foreground"> · signed up {new Date(u.createdAt).toLocaleDateString()}</span>
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyId === u._id} onClick={() => decide(u, true)}>
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" disabled={busyId === u._id} onClick={() => decide(u, false)}>
                    Reject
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
