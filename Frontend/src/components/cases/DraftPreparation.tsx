import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, Circle, ClipboardList, FileText, Mail, Phone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cases } from "@/services/api";
import { DISTRICT_SUGGESTIONS, INDIA_STATES } from "@/data/indiaStates";

interface DraftPreparationProps {
  /** The draft case as returned by the API */
  raw: any;
  isCaseLawyer: boolean;
  isCaseLitigant: boolean;
  onUpdated: (raw: any) => void;
}

const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const LITIGANT_FIELDS = ["name", "mobileNumber", "aadharNumber", "address", "state", "district"] as const;

/**
 * Shown on a draft case (a lawyer accepted a litigant's request). The lawyer and the litigant
 * prepare the filing together: the litigant adds their own details and documents, they talk in
 * the chat below, and the lawyer files it when everything is there.
 */
export function DraftPreparation({ raw, isCaseLawyer, isCaseLitigant, onUpdated }: DraftPreparationProps) {
  const lit = raw.litigant ?? {};
  const detailsDone = LITIGANT_FIELDS.every((f) => Boolean(lit[f])) && Boolean(raw.intake?.litigantDetailsAt);
  const docCount: number = raw.documents?.length ?? 0;
  const clientName: string = raw.litigantUser?.fullName ?? lit.name ?? "the litigant";
  const lawyerName: string = raw.assignedLawyer?.fullName ?? "your lawyer";

  const [form, setForm] = useState({
    name: lit.name ?? "",
    mobileNumber: lit.mobileNumber ?? "",
    aadharNumber: lit.aadharNumber ?? "",
    address: lit.address ?? "",
    state: lit.state ?? "",
    district: lit.district ?? "",
  });
  const [editing, setEditing] = useState(!detailsDone);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const updated = await cases.saveLitigantDetails(raw._id, form);
      toast.success("Details saved", { description: `${lawyerName} has been told.` });
      setEditing(false);
      onUpdated(updated);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not save your details");
    } finally {
      setSaving(false);
    }
  };

  const steps = [
    { done: detailsDone, label: "Litigant's details", hint: isCaseLitigant ? "Fill in the form below" : `Waiting for ${clientName}` },
    { done: docCount > 0, label: "Documents", hint: docCount > 0 ? `${docCount} uploaded` : "FIR, notices, agreements… (Upload Proof, top right)" },
    { done: false, label: "Filing details and submission", hint: isCaseLawyer ? "Court, act, section, relief: you complete these" : `${lawyerName} completes these and files the case` },
  ];

  return (
    <Card className="border-amber-300">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ClipboardList className="h-5 w-5" /> Preparing the case</CardTitle>
        <CardDescription>
          {isCaseLawyer
            ? `You accepted ${clientName}'s request. Collect what you need below and in the chat, then file the case.`
            : `${lawyerName} accepted your request and is preparing your case. Add your details and documents so they can file it.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* What the litigant originally asked */}
        {raw.intake?.summary && (
          <div className="rounded-md bg-secondary/40 p-3 text-sm space-y-1">
            <p className="font-medium">Request{raw.intake.requestedAt ? ` of ${new Date(raw.intake.requestedAt).toLocaleDateString()}` : ""}</p>
            <p className="whitespace-pre-line">{raw.intake.summary}</p>
            {raw.intake.message && <p className="text-muted-foreground italic">"{raw.intake.message}"</p>}
          </div>
        )}

        {/* Checklist */}
        <ol className="space-y-2">
          {steps.map((s) => (
            <li key={s.label} className="flex items-start gap-2 text-sm">
              {s.done ? <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" /> : <Circle className="h-5 w-5 text-muted-foreground shrink-0" />}
              <span><span className="font-medium">{s.label}</span> <span className="text-muted-foreground">· {s.hint}</span></span>
            </li>
          ))}
        </ol>

        {/* Lawyer: client contact + file */}
        {isCaseLawyer && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="font-medium">{clientName}</span>
              {raw.litigantUser?.email && <span className="flex items-center gap-1 text-muted-foreground"><Mail className="h-4 w-4" />{raw.litigantUser.email}</span>}
              {lit.mobileNumber && <span className="flex items-center gap-1 text-muted-foreground"><Phone className="h-4 w-4" />{lit.mobileNumber}</span>}
            </div>
            {detailsDone && (
              <p className="text-sm text-muted-foreground">
                {lit.address}, {lit.district}, {lit.state} · Aadhaar ending {String(lit.aadharNumber).slice(-4)}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild><Link to={`/filecase?caseId=${raw._id}`}><FileText className="h-4 w-4 mr-1" />Complete filing</Link></Button>
              {!detailsDone && <span className="text-sm text-muted-foreground">You can start now; the client's details will be filled in once they add them.</span>}
            </div>
          </div>
        )}

        {/* Litigant: their own details */}
        {isCaseLitigant && (
          editing ? (
            <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <p className="text-sm font-medium">Your details for the court filing</p>
                <p className="text-xs text-muted-foreground">Only you, your lawyer and the court see these.</p>
              </div>
              <div className="space-y-1"><Label htmlFor="dp-name">Full name (as on Aadhaar)</Label><Input id="dp-name" value={form.name} onChange={(e) => set("name", e.target.value)} required minLength={2} /></div>
              <div className="space-y-1"><Label htmlFor="dp-mobile">Mobile number</Label><Input id="dp-mobile" inputMode="numeric" placeholder="10 digits" value={form.mobileNumber} onChange={(e) => set("mobileNumber", e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="dp-aadhaar">Aadhaar number</Label><Input id="dp-aadhaar" inputMode="numeric" placeholder="12 digits" autoComplete="off" value={form.aadharNumber} onChange={(e) => set("aadharNumber", e.target.value)} required /></div>
              <div className="space-y-1">
                <Label htmlFor="dp-state">State</Label>
                <select id="dp-state" className={selectClass} value={form.state} onChange={(e) => set("state", e.target.value)} required>
                  <option value="" disabled>Choose your state</option>
                  {INDIA_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="dp-district">District</Label>
                <Input id="dp-district" list="dp-districts" value={form.district} maxLength={60} onChange={(e) => set("district", e.target.value)} required />
                <datalist id="dp-districts">{(DISTRICT_SUGGESTIONS[form.state] ?? []).map((d) => <option key={d} value={d} />)}</datalist>
              </div>
              <div className="space-y-1 md:col-span-2"><Label htmlFor="dp-address">Full address</Label><Input id="dp-address" value={form.address} onChange={(e) => set("address", e.target.value)} required minLength={5} /></div>
              <div className="md:col-span-2 flex gap-2">
                <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save my details"}</Button>
                {detailsDone && <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>}
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>Your details are saved. Upload any documents with <b>Upload Proof</b>, and use the chat below for questions.</span>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit my details</Button>
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}
