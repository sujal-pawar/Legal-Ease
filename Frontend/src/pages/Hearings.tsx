import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, Clock, Video } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { canJoinNow, meetingService, type Hearing } from "@/services/meeting";

/** /meeting: the signed-in user's upcoming online hearings. */
const Hearings = () => {
  const [hearings, setHearings] = useState<Hearing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    meetingService
      .list()
      .then(setHearings)
      .catch(() => setError("Could not load your hearings."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      <main className="flex-grow mt-24">
        <div className="page-container max-w-4xl">
          <h1 className="text-2xl font-bold tracking-tight mb-1">My hearings</h1>
          <p className="text-muted-foreground mb-6">
            Online hearings you're part of. Judges schedule them from the case page.
          </p>

          {loading ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : error ? (
            <p className="text-red-500">{error}</p>
          ) : hearings.length === 0 ? (
            <p className="text-muted-foreground">You have no upcoming hearings.</p>
          ) : (
            <div className="space-y-4">
              {hearings.map((h) => {
                const when = new Date(h.scheduledAt);
                return (
                  <Card key={h._id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-lg">{h.title}</CardTitle>
                        <Badge variant="outline" className="capitalize">{h.status}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="flex flex-wrap gap-4 text-sm">
                        <span className="flex items-center gap-1"><Calendar className="h-4 w-4" />{when.toLocaleDateString()}</span>
                        <span className="flex items-center gap-1"><Clock className="h-4 w-4" />{when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {h.durationMinutes} min</span>
                        <span className="text-muted-foreground">Case {h.caseNumber}</span>
                      </div>
                      <Button asChild size="sm" variant={canJoinNow(h) ? "default" : "outline"}>
                        <Link to={`/meeting/${h._id}`}>
                          <Video className="h-4 w-4 mr-1" /> {canJoinNow(h) ? "Join" : "Details"}
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Hearings;
