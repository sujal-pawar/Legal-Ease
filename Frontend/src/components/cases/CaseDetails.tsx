import React, { useState, useEffect } from "react";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { 
  ChevronLeft, 
  Calendar, 
  FileText, 
  MessageSquare, 
  Users, 
  Clock,
  Video 
} from "lucide-react";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { cases } from "@/services/api";
import { JudgeCasePanel } from "./JudgeCasePanel";
import { CaseChat } from "./CaseChat";
import { caseStatusInfo, SEVERITY_LABELS } from "@/lib/caseStatus";
import { useCategories } from "@/services/meta";

import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";

const documentTypeLabel = (mimeType?: string) => {
  switch (mimeType) {
    case 'application/pdf': return 'PDF';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': return 'Word';
    case 'image/jpeg': return 'JPG';
    case 'image/png': return 'PNG';
    default: return 'Document';
  }
};

/** Shape the API's case into what this page displays */
const mapCase = (data: any) => ({
  id: data._id,
  title: data.case?.subject || data.litigant?.name || "Unknown Case",
  caseNumber: data.caseNumber || (data.status === 'draft' ? "Draft" : "Pending"),
  status: data.status ? data.status.charAt(0).toUpperCase() + data.status.slice(1) : "Pending",
  date: data.filingDate || data.createdAt || new Date().toISOString(),
  type: data.case?.caseType || "Unknown",
  description: data.case?.causeOfAction || "No description available.",
  judge: data.assignedJudge?.fullName || "Unassigned",
  assignedJudgeId: data.assignedJudge?._id ?? data.assignedJudge ?? null,
  plaintiffs: [data.litigant?.name].filter(Boolean),
  defendants: [data.case?.causeAgainstWhom].filter(Boolean),
  attorneys: [data.assignedLawyer?.fullName].filter(Boolean),
  rawStatus: data.status,
  hearingType: data.hearingType,
  documents: (data.documents || []).map((doc: any) => ({
    id: doc._id,
    title: doc.title,
    date: doc.uploadedAt,
    author: doc.uploadedBy?.fullName || "Unknown",
    type: documentTypeLabel(doc.mimeType),
    hasFile: Boolean(doc.publicId)
  })),
  timeline: (data.timeline || []).map((item: any, index: number) => ({
    id: item._id || `t${index}`,
    event: item.action,
    description: item.description,
    date: item.date
  }))
});

const idOf = (ref: any) => (ref && typeof ref === 'object' ? ref._id : ref) ?? null;

export function CaseDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [caseData, setCaseData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  // The case exactly as the API returned it (judge panel, hearings, judgment and chat read from it)
  const [raw, setRaw] = useState<any>(null);
  const location = useLocation();
  const { labelFor } = useCategories();

  const applyUpdate = (data: any) => {
    setRaw(data);
    setCaseData(mapCase(data));
  };
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fetchCaseDetails = async () => {
      if (!id) return;
      try {
        setLoading(true);
        const data = await cases.getCaseById(id);
        
        applyUpdate(data);
        setError(null);
      } catch (err: any) {
        console.error("Failed to fetch case details:", err);
        setError(
          err?.response?.status === 403
            ? "You don't have access to this case."
            : err?.response?.status === 404
              ? "This case doesn't exist."
              : "Failed to load case details."
        );
      } finally {
        setLoading(false);
      }
    };

    fetchCaseDetails();
  }, [id]);

  // Links like /cases/:id#chat (from the dashboard's Messages list) scroll to the chat once it has rendered
  useEffect(() => {
    if (!loading && location.hash === '#chat') {
      setTimeout(() => document.getElementById('chat')?.scrollIntoView({ behavior: 'smooth' }), 100);
    }
  }, [loading, location.hash]);

  const MAX_UPLOAD_MB = 10;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow picking the same file again later
    if (!file || !id) return;

    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      toast.error(`Files must be smaller than ${MAX_UPLOAD_MB} MB`);
      return;
    }

    const toastId = toast.loading(`Uploading ${file.name}… 0%`);
    try {
      setIsUploading(true);
      const updatedData = await cases.addDocument(id, file, {
        onProgress: (percent) => toast.loading(`Uploading ${file.name}… ${percent}%`, { id: toastId }),
      });
      toast.success("Document uploaded", { id: toastId });
      applyUpdate(updatedData);
    } catch (err: any) {
      console.error("Upload failed:", err);
      toast.error(err?.response?.data?.message || "Failed to upload document", { id: toastId });
    } finally {
      setIsUploading(false);
    }
  };

  const handleViewDocument = async (docId: string) => {
    if (!id) return;
    // Open the tab first (browsers block pop-ups opened after an await), then point it at the signed link
    const tab = window.open('', '_blank');
    try {
      const url = await cases.getDocumentUrl(id, docId);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (err: any) {
      tab?.close();
      toast.error(err?.response?.data?.message || "Could not open the document");
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const [isActionLoading, setIsActionLoading] = useState(false);
  const [decision, setDecision] = useState({
    severity: 'medium',
    hearingType: 'online',
    description: ''
  });

  const handleJudgeAction = async (status: 'approved' | 'rejected') => {
    if (!id) return;
    try {
      setIsActionLoading(true);
      const updated = await cases.performAction(id, {
        status,
        ...decision
      });
      toast.success(`Case ${status === 'approved' ? 'accepted' : 'rejected'} successfully`);
      applyUpdate(updated);
    } catch (err) {
      console.error("Action failed:", err);
      toast.error("Failed to update case status");
    } finally {
      setIsActionLoading(false);
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-muted-foreground">Loading case details...</div>;
  }

  if (error || !caseData || !raw) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold">Case not found</h2>
        <p className="text-muted-foreground mt-2">{error || "The case you're looking for doesn't exist or has been moved."}</p>
        <Button asChild className="mt-4">
          <Link to="/cases">Back to Cases</Link>
        </Button>
      </div>
    );
  }

  // Login returns `id`, /auth/me returns `_id`; accept either
  const currentUserId = user?.id ?? (user as { _id?: string } | null)?._id;
  const isAssignedJudge =
    user?.role === 'judge' && !!caseData.assignedJudgeId && String(caseData.assignedJudgeId) === String(currentUserId);

  const statusInfo = caseStatusInfo(raw.status);
  const isCaseLawyer = user?.role === 'lawyer' && String(idOf(raw.assignedLawyer)) === String(currentUserId);
  const isCaseLitigant = user?.role === 'litigant' && String(idOf(raw.litigantUser)) === String(currentUserId);
  // Chat opens once a lawyer and a litigant account are both on the case
  const canChat = (isCaseLawyer || isCaseLitigant) && !!raw.assignedLawyer && !!raw.litigantUser;
  const chatWith = isCaseLawyer ? raw.litigantUser?.fullName : raw.assignedLawyer?.fullName;
  const next = raw.nextHearing?.date ? raw.nextHearing : null;
  const pastHearings: any[] = [...(raw.hearings || [])].reverse();

  const openJudgment = async () => {
    const tab = window.open('', '_blank');
    try {
      const url = await cases.getJudgmentUrl(raw._id);
      if (tab) tab.location.href = url; else window.location.href = url;
    } catch (err: any) {
      tab?.close();
      toast.error(err?.response?.data?.message || "Could not open the judgment");
    }
  };

  return (
    <div className="space-y-6">
      {/* Judge Action Panel - Only visible to Judge for pending cases */}
      {isAssignedJudge && caseData.status.toLowerCase() === 'pending' && (
        <Card className="border-primary/50 bg-primary/5 mb-6">
          <CardHeader>
            <CardTitle className="text-lg">Judge Decision Required</CardTitle>
            <CardDescription>Review this case filing and set initial parameters</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Case Severity</Label>
                <div className="flex gap-2">
                  {['low', 'medium', 'high'].map((sev) => (
                    <Button
                      key={sev}
                      variant={decision.severity === sev ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setDecision({ ...decision, severity: sev })}
                      className="capitalize"
                    >
                      {sev}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label>Hearing Preference</Label>
                <div className="flex gap-2">
                  {['online', 'offline'].map((type) => (
                    <Button
                      key={type}
                      variant={decision.hearingType === type ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setDecision({ ...decision, hearingType: type })}
                      className="capitalize"
                    >
                      {type}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Remarks / Initial Instructions</Label>
              <textarea
                className="w-full min-h-[80px] p-2 rounded-md border bg-background text-sm"
                placeholder="Enter any initial instructions or reasons for the decision..."
                value={decision.description}
                onChange={(e) => setDecision({ ...decision, description: e.target.value })}
              />
            </div>
          </CardContent>
          <CardFooter className="flex justify-end gap-3">
            <Button 
              variant="destructive" 
              onClick={() => handleJudgeAction('rejected')}
              disabled={isActionLoading}
            >
              Reject Case
            </Button>
            <Button 
              onClick={() => handleJudgeAction('approved')}
              disabled={isActionLoading}
            >
              {isActionLoading ? 'Processing...' : 'Accept & Categorize'}
            </Button>
          </CardFooter>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Button variant="ghost" size="icon" asChild>
            <Link to="/cases">
              <ChevronLeft className="h-5 w-5" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold tracking-tight">{caseData.title}</h1>
          <Badge variant="outline" className={`ml-2 ${statusInfo.className}`} title={statusInfo.help}>
            {statusInfo.label}
          </Badge>
        </div>
        <div className="flex items-center space-x-2">
          {(user?.role === 'lawyer' || user?.role === 'litigant') && (
            <>
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                onChange={handleFileChange}
                accept=".pdf,.docx,.jpg,.jpeg,.png"
              />
              <Button 
                variant="outline" 
                className="flex items-center gap-2"
                onClick={handleUploadClick}
                disabled={isUploading}
              >
                <FileText className="h-4 w-4" /> {isUploading ? "Uploading..." : "Upload Proof"}
              </Button>
            </>
          )}
        </div>
      </div>

      {raw.status === 'draft' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {isCaseLawyer
              ? "This case is a draft. Complete the filing details to file it with the court."
              : "Your lawyer is preparing the filing. You'll see the case number once it's filed."}
          </p>
          {isCaseLawyer && <Button asChild size="sm"><Link to={`/filecase?caseId=${raw._id}`}>Complete filing</Link></Button>}
        </div>
      )}

      {isAssignedJudge && raw.status !== 'pending' && (
        <JudgeCasePanel
          key={raw.updatedAt}
          caseId={raw._id}
          raw={raw}
          onUpdated={applyUpdate}
          onPatch={(fields) => setRaw((r: any) => ({ ...r, ...fields }))}
        />
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Case Overview</CardTitle>
          <CardDescription>
            Case #{caseData.caseNumber} • {raw.category ? labelFor(raw.category) : caseData.type}
            {raw.subType ? ` (${raw.subType})` : ''}
            {raw.severity ? ` • ${SEVERITY_LABELS[raw.severity]} priority` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p>{caseData.description}</p>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">Judge</p>
                <p className="text-sm text-muted-foreground">{caseData.judge}</p>
              </div>
              
              <div className="space-y-2">
                <p className="text-sm font-medium">Filed On</p>
                <p className="text-sm text-muted-foreground">{new Date(caseData.date).toLocaleDateString()}</p>
              </div>
              
              <div className="space-y-2">
                <p className="text-sm font-medium">Plaintiff(s)</p>
                <p className="text-sm text-muted-foreground">{caseData.plaintiffs.length > 0 ? caseData.plaintiffs.join(", ") : "N/A"}</p>
              </div>
              
              <div className="space-y-2">
                <p className="text-sm font-medium">Defendant(s)</p>
                <p className="text-sm text-muted-foreground">{caseData.defendants.length > 0 ? caseData.defendants.join(", ") : "N/A"}</p>
              </div>
              
              <div className="space-y-2">
                <p className="text-sm font-medium">Attorneys</p>
                <p className="text-sm text-muted-foreground">{caseData.attorneys.length > 0 ? caseData.attorneys.join(", ") : "N/A"}</p>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Next hearing</p>
                <p className="text-sm text-muted-foreground">
                  {next
                    ? `${new Date(next.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${next.hearingType === 'online' ? 'Online' : 'In court'}`
                    : raw.status === 'disposed' ? 'None (case closed)' : 'Not fixed yet'}
                </p>
              </div>

              {raw.disposal?.outcome && (
                <div className="space-y-2 md:col-span-2 rounded-md border p-3">
                  <p className="text-sm font-medium">
                    Disposed on {new Date(raw.disposal.date).toLocaleDateString()}: <span className="capitalize">{raw.disposal.outcome}</span>
                  </p>
                  {raw.disposal.summary && <p className="text-sm text-muted-foreground whitespace-pre-line">{raw.disposal.summary}</p>}
                </div>
              )}

              {raw.judgment?.publicId && (
                <div className="md:col-span-2 flex flex-wrap items-center gap-3">
                  <Button variant="outline" size="sm" onClick={openJudgment}><FileText className="h-4 w-4 mr-1" />Download judgment</Button>
                  <span className="text-xs text-muted-foreground">Uploaded {new Date(raw.judgment.deliveredAt).toLocaleDateString()}</span>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="hearings" className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="hearings">Hearings</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
        </TabsList>
        
        <TabsContent value="hearings" className="space-y-4 mt-6">
          {!next && pastHearings.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">No hearings yet.</div>
          )}
          {next && (
            <Card className="hover-card">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg">Next hearing</CardTitle>
                  <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20">Upcoming</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="flex items-center space-x-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm">{new Date(next.date).toLocaleDateString()}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm">{new Date(next.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Video className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm">{next.hearingType === 'online' ? 'Online (video)' : 'In court'}</span>
                  </div>
                </div>
                {next.hearingType === 'online' && next.meeting && (
                  <div className="mt-4 flex justify-end">
                    <Button size="sm" onClick={() => navigate(`/meeting/${idOf(next.meeting)}`)}>Open hearing room</Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          {pastHearings.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">Past hearings</h3>
              <ul className="divide-y rounded-md border">
                {pastHearings.map((h: any) => (
                  <li key={h._id} className="p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{new Date(h.date).toLocaleDateString()} · {h.hearingType === 'online' ? 'Online' : 'In court'}</span>
                      <span>{h.outcome}</span>
                    </div>
                    {h.summary && <p className="text-muted-foreground mt-1 whitespace-pre-line">{h.summary}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </TabsContent>

        <TabsContent value="documents" className="mt-6">
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Author</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {caseData.documents.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                      No documents available.
                    </TableCell>
                  </TableRow>
                ) : (
                  caseData.documents.map((doc: any) => (
                    <TableRow key={doc.id}>
                      <TableCell className="font-medium">{doc.title}</TableCell>
                      <TableCell>{doc.type}</TableCell>
                      <TableCell>{new Date(doc.date).toLocaleDateString()}</TableCell>
                      <TableCell>{doc.author}</TableCell>
                      <TableCell className="text-right">
                        {doc.hasFile ? (
                          <Button variant="ghost" size="sm" onClick={() => handleViewDocument(doc.id)}>View</Button>
                        ) : (
                          <span className="text-xs text-muted-foreground" title="Added before uploads were enabled. Upload it again.">No file</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        
        <TabsContent value="timeline" className="space-y-4 mt-6">
          <div className="border-l-2 border-muted pl-6 space-y-6 ml-4">
            {caseData.timeline.length === 0 ? (
               <div className="text-muted-foreground py-4">No timeline events recorded.</div>
            ) : (
              caseData.timeline.map((item: any) => (
                <div key={item.id} className="relative">
                  <div className="absolute -left-[30px] h-5 w-5 rounded-full bg-primary flex items-center justify-center">
                    <div className="h-2 w-2 rounded-full bg-white"></div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium">{item.event}</p>
                    {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
                    <p className="text-xs text-muted-foreground">
                      {new Date(item.date).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </TabsContent>
      </Tabs>

      {canChat && currentUserId && (
        <CaseChat caseId={raw._id} currentUserId={String(currentUserId)} otherName={chatWith} />
      )}
    </div>
  );
}
