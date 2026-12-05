import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowRight, Search } from "lucide-react";
import { cases as casesApi, type CaseListParams } from "@/services/api";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/services/meta";
import { caseStatusInfo, SEVERITY_LABELS } from "@/lib/caseStatus";

const selectClass = "h-10 rounded-md border border-input bg-background px-3 text-sm";
const PAGE_SIZE = 20;

const STATUS_OPTIONS = ["draft", "pending", "approved", "processing", "rejected", "disposed"];

/** All cases the user may see, with filters and sorting done on the server. */
export function CaseList() {
  const { user } = useAuth();
  const { categories, labelFor } = useCategories();
  const isJudge = user?.role === "judge";

  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState<CaseListParams>({
    // Judges and lawyers work through their cases by priority; others by newest
    sort: isJudge || user?.role === "lawyer" ? "priority" : "filingDate",
    page: 1,
  });
  const [rows, setRows] = useState<any[]>([]);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Wait until typing pauses before searching
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search: searchInput.trim() || undefined, page: 1 })), 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    casesApi.getCases({ ...filters, limit: PAGE_SIZE })
      .then((data) => {
        if (!alive) return;
        setRows(data.eFiledCases);
        setPages(data.pagination.pages || 1);
        setTotal(data.pagination.total);
        setError(null);
      })
      .catch(() => alive && setError("Failed to load cases."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [filters]);

  const set = (patch: Partial<CaseListParams>) => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const hasFilters = Boolean(filters.status || filters.category || filters.severity || filters.tag || filters.search);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search by name, subject or cause of action" className="pl-10" value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)} aria-label="Search cases" />
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Status" className={selectClass} value={filters.status ?? ""} onChange={(e) => set({ status: e.target.value || undefined })}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{caseStatusInfo(s).label}</option>)}
          </select>
          <select aria-label="Category" className={selectClass} value={filters.category ?? ""} onChange={(e) => set({ category: e.target.value || undefined })}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
          <select aria-label="Priority" className={selectClass} value={filters.severity ?? ""} onChange={(e) => set({ severity: e.target.value || undefined })}>
            <option value="">Any priority</option>
            {Object.entries(SEVERITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {isJudge && (
            <Input aria-label="Tag" placeholder="Tag" className="w-32" value={filters.tag ?? ""}
              onChange={(e) => set({ tag: e.target.value.trim().toLowerCase() || undefined })} />
          )}
          <select aria-label="Sort" className={selectClass} value={filters.sort} onChange={(e) => set({ sort: e.target.value as CaseListParams["sort"] })}>
            <option value="priority">Sort: priority</option>
            <option value="nextHearing">Sort: next hearing</option>
            <option value="filingDate">Sort: newest filed</option>
          </select>
          {hasFilters && (
            <Button variant="ghost" onClick={() => { setSearchInput(""); setFilters((f) => ({ sort: f.sort, page: 1 })); }}>Clear</Button>
          )}
        </div>
      </div>

      <div className="rounded-lg border overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-muted-foreground">Loading cases…</div>
        ) : error ? (
          <div className="p-8 text-center text-red-500">{error}</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">{hasFilters ? "No cases match these filters." : "No cases yet."}</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Case</TableHead>
                <TableHead>Number</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Next hearing</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Open</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => {
                const status = caseStatusInfo(c.status);
                return (
                  <TableRow key={c._id}>
                    <TableCell className="font-medium max-w-xs truncate">
                      {c.case?.subject || c.litigant?.name || "Untitled case"}
                      {isJudge && c.tags?.length > 0 && (
                        <span className="ml-2 inline-flex gap-1">{c.tags.map((t: string) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{c.caseNumber || (c.status === "draft" ? "Draft" : "—")}</TableCell>
                    <TableCell>{c.category ? labelFor(c.category) : c.case?.caseType || "—"}</TableCell>
                    <TableCell>{c.severity ? SEVERITY_LABELS[c.severity] : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {c.nextHearing?.date ? new Date(c.nextHearing.date).toLocaleDateString() : "—"}
                    </TableCell>
                    <TableCell><Badge variant="outline" className={status.className}>{status.label}</Badge></TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" asChild>
                        <Link to={`/cases/${c._id}`} aria-label={`Open case ${c.caseNumber || ""}`}><ArrowRight className="h-4 w-4" /></Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {!loading && total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{total} cases · page {filters.page} of {pages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={(filters.page ?? 1) <= 1} onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) - 1 }))}>Previous</Button>
            <Button variant="outline" size="sm" disabled={(filters.page ?? 1) >= pages} onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}
