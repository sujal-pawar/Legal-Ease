import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Calendar, Clock, Users } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { VideoCall } from "@/components/meeting/VideoCall";
import { canJoinNow, meetingService, type Hearing, type JoinDetails } from "@/services/meeting";

/** /meeting/:id: hearing details and the video room. This is the link sent in invitation emails. */
const HearingRoom = () => {
  const { id } = useParams<{ id: string }>();
  const [hearing, setHearing] = useState<Hearing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [call, setCall] = useState<JoinDetails | null>(null);

  useEffect(() => {
    if (!id) return;
    meetingService
      .get(id)
      .then(setHearing)
      .catch((err) => {
        const status = err?.response?.status;
        setError(
          status === 403 ? "You're not a participant in this hearing."
            : status === 404 ? "This hearing doesn't exist."
            : "Could not load the hearing."
        );
      });
  }, [id]);

  const join = async () => {
    if (!id) return;
    try {
      setJoining(true);
      setCall(await meetingService.join(id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not join the hearing");
    } finally {
      setJoining(false);
    }
  };

  const caseId = hearing && typeof hearing.case === "object" ? hearing.case._id : hearing?.case;
  const when = hearing ? new Date(hearing.scheduledAt) : null;

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      <main className="flex-grow mt-24">
        <div className="page-container max-w-5xl">
          {error ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">{error}</p>
              <Button asChild className="mt-4"><Link to="/meeting">My hearings</Link></Button>
            </div>
          ) : !hearing || !when ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">{hearing.title}</h1>
                <p className="text-muted-foreground">
                  Case {caseId ? <Link className="underline" to={`/cases/${caseId}`}>{hearing.caseNumber}</Link> : hearing.caseNumber}
                </p>
              </div>

              {call ? (
                <VideoCall
                  appId={call.appId}
                  channel={call.channel}
                  token={call.token}
                  uid={call.uid}
                  onLeave={() => setCall(null)}
                  onError={(e) => {
                    toast.error(`Video error: ${e.message}`);
                    setCall(null);
                  }}
                />
              ) : (
                <Card>
                  <CardHeader><CardTitle className="text-lg">Hearing details</CardTitle></CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-6 text-sm">
                      <span className="flex items-center gap-1"><Calendar className="h-4 w-4" />{when.toLocaleDateString()}</span>
                      <span className="flex items-center gap-1"><Clock className="h-4 w-4" />{when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {hearing.durationMinutes} min</span>
                      <span className="flex items-center gap-1">
                        <Users className="h-4 w-4" />
                        {hearing.participants.map((p) => `${p.fullName} (${p.role})`).join(", ")}
                      </span>
                    </div>
                    {canJoinNow(hearing) ? (
                      <Button onClick={join} disabled={joining}>{joining ? "Connecting…" : "Join hearing"}</Button>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {hearing.status === "completed" || hearing.status === "cancelled"
                          ? `This hearing is ${hearing.status}.`
                          : "You can join from 15 minutes before the start time. Your camera and microphone will be used."}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default HearingRoom;
