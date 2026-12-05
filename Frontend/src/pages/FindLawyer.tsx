import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Briefcase, MapPin, Search, Send } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/services/meta";
import { caseRequests, lawyers as lawyersApi, type CaseRequest, type LawyerListing } from "@/services/caseRequests";
import { DISTRICT_SUGGESTIONS, INDIA_STATES } from "@/data/indiaStates";

const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const MIN_SUMMARY = 20;

/** /find-lawyer: a litigant describes the problem, sees matching verified lawyers, and sends one a request. */
const FindLawyer = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { categories, labelFor, requestExpiryDays } = useCategories();

  const [category, setCategory] = useState("");
  const [subType, setSubType] = useState("");
  const [state, setState] = useState("");
  const [district, setDistrict] = useState("");
  const [summary, setSummary] = useState("");

  const [results, setResults] = useState<LawyerListing[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [openRequest, setOpenRequest] = useState<CaseRequest | null>(null);
  const [chosen, setChosen] = useState<LawyerListing | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const subTypes = useMemo(() => categories.find((c) => c.key === category)?.subTypes ?? [], [categories, category]);

  // A litigant can have one open request at a time
  useEffect(() => {
    if (user?.role !== "litigant") return;
    caseRequests.list("pending").then((list) => setOpenRequest(list[0] ?? null)).catch(() => {});
  }, [user?.role]);

  if (user?.role !== "litigant") {
    return (
      <Shell>
        <p className="text-muted-foreground">
          {user ? "Finding a lawyer is for litigants." : <>Please <Link className="underline" to="/auth">log in</Link> as a litigant to find a lawyer.</>}
        </p>
      </Shell>
    );
  }

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (summary.trim().length < MIN_SUMMARY) {
      toast.error(`Describe your problem in at least ${MIN_SUMMARY} characters`);
      return;
    }
    try {
      setSearching(true);
      const data = await lawyersApi.search({ category, state, district });
      setResults(data.lawyers);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Search failed");
    } finally {
      setSearching(false);
    }
  };

  const sendRequest = async () => {
    if (!chosen) return;
    try {
      setSending(true);
      const created = await caseRequests.create({
        lawyerId: chosen._id, category, subType: subType || undefined, state, district, summary, message: message.trim() || undefined,
      });
      toast.success(`Request sent to ${chosen.fullName}`, {
        description: `They have ${requestExpiryDays} days to reply. We'll email you when they do.`,
        duration: 8000,
      });
      setOpenRequest(created);
      setChosen(null);
      navigate("/dashboard");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not send the request");
    } finally {
      setSending(false);
    }
  };

  const openWith = openRequest && typeof openRequest.lawyer === "object" ? openRequest.lawyer.fullName : "a lawyer";

  return (
    <Shell>
      {openRequest && (
        <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm">
          You already have an open request with <strong>{openWith}</strong> (expires {new Date(openRequest.expiresAt).toLocaleDateString()}).
          You can send another once they reply, or withdraw it from your <Link className="underline" to="/dashboard">dashboard</Link>.
        </div>
      )}

      <Card className="mb-8">
        <CardHeader>
          <CardTitle>Describe your case</CardTitle>
          <CardDescription>Only the lawyer you choose sees this. Your phone number and address are shared only if they accept.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={search} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="fl-category">Type of case</Label>
              <select id="fl-category" className={selectClass} value={category} required
                onChange={(e) => { setCategory(e.target.value); setSubType(""); setResults(null); }}>
                <option value="" disabled>Choose a category</option>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fl-subtype">More specifically (optional)</Label>
              <select id="fl-subtype" className={selectClass} value={subType} disabled={!category} onChange={(e) => setSubType(e.target.value)}>
                <option value="">Not sure</option>
                {subTypes.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fl-state">State</Label>
              <select id="fl-state" className={selectClass} value={state} required
                onChange={(e) => { setState(e.target.value); setResults(null); }}>
                <option value="" disabled>Choose your state</option>
                {INDIA_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fl-district">District</Label>
              <Input id="fl-district" list="fl-districts" placeholder="e.g. Pune" value={district} required maxLength={60}
                onChange={(e) => setDistrict(e.target.value)} />
              <datalist id="fl-districts">
                {(DISTRICT_SUGGESTIONS[state] ?? []).map((d) => <option key={d} value={d} />)}
              </datalist>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="fl-summary">What happened?</Label>
              <Textarea id="fl-summary" rows={4} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)}
                placeholder="Briefly describe the facts: what happened, when, and what you want to achieve." required />
              <p className="text-xs text-muted-foreground">{summary.trim().length}/2000 · at least {MIN_SUMMARY} characters</p>
            </div>
            <div className="md:col-span-2">
              <Button type="submit" disabled={searching || !category || !state}>
                <Search className="h-4 w-4 mr-1" /> {searching ? "Searching…" : "Find lawyers"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {results && (
        <section>
          <h2 className="text-lg font-semibold mb-1">
            {results.length === 0 ? "No lawyers found" : `${results.length} lawyer${results.length === 1 ? "" : "s"} for ${labelFor(category)} cases in ${state}`}
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            {results.length === 0
              ? "No verified lawyer lists this type of case in your state yet. Try a nearby category, or check again later."
              : "Lawyers who practise in your district are listed first. Every lawyer here has been verified by the court administrator."}
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {results.map((l) => (
              <Card key={l._id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-lg">{l.fullName}</CardTitle>
                    {l.matchesDistrict && <Badge variant="secondary">Your district</Badge>}
                  </div>
                  <CardDescription className="flex flex-wrap gap-1 pt-1">
                    {(l.profile?.specialization ?? []).map((k) => <Badge key={k} variant="outline">{labelFor(k)}</Badge>)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <MapPin className="h-4 w-4 shrink-0" />
                    {(l.profile?.practiceLocations ?? []).filter((p) => p.state === state)
                      .map((p) => p.district || `All of ${p.state}`).join(", ")}
                  </p>
                  {typeof l.profile?.yearsOfExperience === "number" && l.profile.yearsOfExperience > 0 && (
                    <p className="flex items-center gap-1 text-muted-foreground"><Briefcase className="h-4 w-4" />{l.profile.yearsOfExperience} years of practice</p>
                  )}
                  {l.profile?.bio && <p>{l.profile.bio}</p>}
                  <Button size="sm" className="mt-2" disabled={!!openRequest} onClick={() => { setChosen(l); setMessage(""); }}>
                    <Send className="h-4 w-4 mr-1" /> Request this lawyer
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      <Dialog open={!!chosen} onOpenChange={(o) => !o && setChosen(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send request to {chosen?.fullName}</DialogTitle>
            <DialogDescription>
              They'll see your description of the case. They have {requestExpiryDays} days to accept or decline.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="fl-message">Message (optional)</Label>
            <Textarea id="fl-message" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="Anything else the lawyer should know, e.g. a hearing date already fixed." />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChosen(null)}>Cancel</Button>
            <Button onClick={sendRequest} disabled={sending}>{sending ? "Sending…" : "Send request"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  );
};

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-col min-h-screen">
    <Navbar />
    <main className="flex-grow mt-24">
      <div className="page-container max-w-5xl">
        <h1 className="text-2xl font-bold tracking-tight mb-1">Find a lawyer</h1>
        <p className="text-muted-foreground mb-6">Tell us about your case and choose from verified lawyers who handle it in your area.</p>
        {children}
      </div>
    </main>
    <Footer />
  </div>
);

export default FindLawyer;
