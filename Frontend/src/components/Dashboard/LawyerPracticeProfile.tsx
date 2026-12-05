import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MapPin, Plus, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { auth, users } from "@/services/api";
import { useCategories } from "@/services/meta";
import { DISTRICT_SUGGESTIONS, INDIA_STATES } from "@/data/indiaStates";

type Location = { state: string; district: string };
const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/**
 * Lawyer's own "Find a lawyer" listing: case categories, where they practise, short bio.
 * Litigants only find lawyers who have at least one category and one location.
 */
export function LawyerPracticeProfile() {
  const { user } = useAuth();
  const { categories } = useCategories();
  const [specialization, setSpecialization] = useState<string[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [bio, setBio] = useState("");
  const [newState, setNewState] = useState("");
  const [newDistrict, setNewDistrict] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  const userId = user?.id ?? (user as { _id?: string } | null)?._id;

  useEffect(() => {
    auth.getCurrentUser()
      .then((me: any) => {
        // Old free-text specialisations that aren't category keys are dropped from the picker
        setSpecialization((me.profile?.specialization ?? []).filter((k: string) => /^[a-z]+$/.test(k)));
        setLocations(me.profile?.practiceLocations ?? []);
        setBio(me.profile?.bio ?? "");
      })
      .catch(() => toast.error("Could not load your profile"))
      .finally(() => setLoaded(true));
  }, []);

  const toggle = (key: string) =>
    setSpecialization((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));

  const addLocation = () => {
    if (!newState) return;
    const district = newDistrict.trim();
    if (locations.some((l) => l.state === newState && l.district.toLowerCase() === district.toLowerCase())) return;
    setLocations((l) => [...l, { state: newState, district }]);
    setNewDistrict("");
  };

  const save = async () => {
    if (!userId) return;
    try {
      setSaving(true);
      await users.updateProfile(userId, { profile: { specialization, practiceLocations: locations, bio } });
      toast.success("Practice profile saved");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not save your profile");
    } finally {
      setSaving(false);
    }
  };

  const findable = specialization.length > 0 && locations.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your listing in "Find a lawyer"</CardTitle>
        <CardDescription>
          {findable
            ? "Litigants looking for these kinds of cases in these places can find you."
            : "Add at least one type of case and one place you practise, or litigants won't find you."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!loaded ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <div className="space-y-2">
              <Label>Types of case you take</Label>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <Button key={c.key} type="button" size="sm" variant={specialization.includes(c.key) ? "default" : "outline"}
                    aria-pressed={specialization.includes(c.key)} onClick={() => toggle(c.key)}>
                    {c.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Where you practise</Label>
              {locations.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {locations.map((l) => (
                    <li key={`${l.state}|${l.district}`} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
                      <MapPin className="h-3 w-3" />
                      {l.district ? `${l.district}, ${l.state}` : `All of ${l.state}`}
                      <button type="button" aria-label={`Remove ${l.district || l.state}`} className="ml-1 text-muted-foreground hover:text-foreground"
                        onClick={() => setLocations((all) => all.filter((x) => x !== l))}>
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <select aria-label="State" className={selectClass} value={newState} onChange={(e) => setNewState(e.target.value)}>
                  <option value="">State</option>
                  {INDIA_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <Input aria-label="District" list="lpp-districts" placeholder="District (blank = whole state)" value={newDistrict}
                  maxLength={60} onChange={(e) => setNewDistrict(e.target.value)} />
                <datalist id="lpp-districts">
                  {(DISTRICT_SUGGESTIONS[newState] ?? []).map((d) => <option key={d} value={d} />)}
                </datalist>
                <Button type="button" variant="outline" onClick={addLocation} disabled={!newState}><Plus className="h-4 w-4 mr-1" />Add</Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="lpp-bio">Short introduction</Label>
              <Textarea id="lpp-bio" rows={3} maxLength={600} value={bio} onChange={(e) => setBio(e.target.value)}
                placeholder="e.g. Criminal defence and bail matters at the Pune district courts." />
              <p className="text-xs text-muted-foreground">
                Keep it factual. Bar Council rules don't allow advertising or soliciting work.
              </p>
            </div>

            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save listing"}</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
