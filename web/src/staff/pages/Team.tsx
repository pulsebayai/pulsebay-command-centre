import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, MailPlus, Pencil, Power } from "lucide-react";
import { admin, must, rpc, supabase } from "../../shared/supabase";
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Field, Input, PageTitle, Pills, Sheet, Spinner, Toggle, useToast } from "../../shared/ui";
import { useMe, type Role } from "../auth/AuthContext";
import { useFresh } from "../auth/Reverify";
import { ROLE_LABEL } from "../Layout";

type Location = { id: string; code: string; name: string; active: boolean };
type Person = { user_id: string; email: string; full_name: string; role: Role; kyc_verifier: boolean; status: "active" | "disabled"; created_at: string };
type Invite = { id: string; email: string; full_name: string; role: Role; kyc_verifier: boolean; location_ids: string[]; created_at: string };
type EditRole = "staff" | "landlord";

function useTeam() {
  return useQuery({
    queryKey: ["team"],
    queryFn: async () => {
      const [people, links, locations, invites] = await Promise.all([
        supabase.from("staff_users").select("user_id,email,full_name,role,kyc_verifier,status,created_at").order("full_name"),
        supabase.from("staff_user_locations").select("user_id,location_id"),
        supabase.from("locations").select("id,code,name,active").order("sort"),
        supabase.from("staff_invites").select("id,email,full_name,role,kyc_verifier,location_ids,created_at")
          .is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }),
      ]);
      const locs = must(links) as { user_id: string; location_id: string }[];
      return {
        people: must(people) as Person[],
        locationsOf: (id: string) => locs.filter((l) => l.user_id === id).map((l) => l.location_id),
        locations: must(locations) as Location[],
        invites: must(invites) as Invite[],
      };
    },
  });
}

export default function TeamPage() {
  const me = useMe();
  const team = useTeam();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const fresh = useFresh();

  const retry = useMutation({
    mutationFn: async (inv: Invite) => { await fresh(); await admin({ action: "create_account", invite_id: inv.id }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["team"] }); toast("Account created. They can sign in now."); },
    onError: (e) => e.message !== "Cancelled." && toast(e.message, "error"),
  });
  const revoke = useMutation({
    mutationFn: (inv: Invite) => rpc("revoke_invite", { p_invite: inv.id }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["team"] }); toast("Invite withdrawn"); },
    onError: (e) => toast(e.message, "error"),
  });

  if (!me.isSuper) return <Empty title="Only super admins can manage the team" />;
  if (team.isLoading) return <Spinner label="Loading the team…" />;
  if (team.error) return <ErrorNote error={team.error} />;
  const { people, invites, locations, locationsOf } = team.data!;
  const locName = (ids: string[]) => ids.map((id) => locations.find((l) => l.id === id)?.code ?? "?").join(", ");

  return (
    <>
      <PageTitle title="Team" sub="Who can sign in to Command Centre, and what they can see."
        action={<Button onClick={() => setInviting(true)}><MailPlus className="size-4" /> Invite</Button>} />

      {invites.length > 0 && (
        <Card className="mb-4">
          <h2 className="px-4 pt-3 pb-2 text-sm font-semibold text-ink-2">Waiting for an account</h2>
          <ul className="divide-y divide-line">
            {invites.map((i) => (
              <li key={i.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-48">
                  <p className="font-medium">{i.full_name || i.email}</p>
                  <p className="text-sm text-ink-3">{i.email} · {ROLE_LABEL[i.role]}{i.role === "landlord" ? ` · ${locName(i.location_ids)}` : ""}</p>
                </div>
                <Button variant="outline" busy={retry.isPending && retry.variables?.id === i.id} onClick={() => retry.mutate(i)}>Create account</Button>
                <Button variant="ghost" onClick={() => revoke.mutate(i)}>Withdraw</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <ul className="divide-y divide-line">
          {people.map((p) => {
            const locked = p.role === "super_admin" || p.user_id === me.user_id;
            return (
              <li key={p.user_id} className="px-4 py-3 flex items-center gap-3">
                <Avatar name={p.full_name || p.email} side={p.role === "landlord" ? "landlord" : "pulsebay"} size={36} />
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{p.full_name || p.email}{p.user_id === me.user_id && <span className="text-ink-3 font-normal"> (you)</span>}</p>
                  <p className="text-sm text-ink-3 truncate">{p.email}</p>
                </div>
                <div className="hidden sm:flex flex-wrap gap-1.5 justify-end">
                  <Badge tone={p.role === "super_admin" ? "blue" : "grey"}>{ROLE_LABEL[p.role]}</Badge>
                  {p.role === "landlord" && <Badge>{locName(locationsOf(p.user_id))}</Badge>}
                  {p.kyc_verifier && <Badge tone="green">KYC verifier</Badge>}
                  {p.status === "disabled" && <Badge tone="red">Access off</Badge>}
                </div>
                {!locked && (
                  <button className="p-2 rounded-lg hover:bg-mist text-ink-2" aria-label={`Change ${p.full_name || p.email}`} onClick={() => setEditing(p)}>
                    <Pencil className="size-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="text-xs text-ink-3 mt-3">Super admins (Sankar and Raja) are set when the system is installed and can't be changed here.</p>

      <InviteSheet open={inviting} onClose={() => setInviting(false)} locations={locations} />
      {editing && <EditSheet person={editing} current={locationsOf(editing.user_id)} locations={locations} onClose={() => setEditing(null)} />}
    </>
  );
}

function LocationPicker({ locations, value, onChange }: { locations: Location[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {locations.filter((l) => l.active).map((l) => {
        const on = value.includes(l.id);
        return (
          <button type="button" key={l.id} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== l.id) : [...value, l.id])}
            className={on ? "h-9 px-3.5 rounded-full text-sm font-medium border bg-ink text-white border-ink" : "h-9 px-3.5 rounded-full text-sm font-medium border bg-white text-ink-2 border-line"}>
            {l.name}
          </button>
        );
      })}
    </div>
  );
}

const ROLE_OPTIONS: { value: EditRole; label: string }[] = [
  { value: "staff", label: "Pulsebay staff" },
  { value: "landlord", label: "Landlord" },
];
const ROLE_HINT: Record<EditRole, string> = {
  staff: "Sees every location. KYC files only if marked as a KYC verifier.",
  landlord: "Sees what's due and pending for their locations only. Never sees KYC files.",
};

function InviteSheet({ open, onClose, locations }: { open: boolean; onClose: () => void; locations: Location[] }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<EditRole>("staff");
  const [verifier, setVerifier] = useState(false);
  const [locs, setLocs] = useState<string[]>([]);
  const qc = useQueryClient();
  const toast = useToast();
  const fresh = useFresh();

  const send = useMutation({
    mutationFn: async () => {
      await fresh();
      const id = await rpc<string>("invite_staff", {
        p_email: email, p_full_name: name, p_role: role,
        p_kyc_verifier: role === "staff" && verifier, p_location_ids: role === "landlord" ? locs : [],
      });
      await admin({ action: "create_account", invite_id: id });
    },
    onSuccess: () => {
      toast(`${name.split(" ")[0] || "They"} can now sign in at this address with ${email.trim().toLowerCase()}`);
      setEmail(""); setName(""); setRole("staff"); setVerifier(false); setLocs([]);
      onClose();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["team"] }),
  });

  return (
    <Sheet open={open} onClose={onClose} title="Invite someone"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={send.isPending} onClick={() => send.mutate()} disabled={!email || name.trim().length < 2 || (role === "landlord" && !locs.length)}>Invite</Button></>}>
      <div className="space-y-4">
        <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Email" hint="They sign in with codes sent to this address.">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@pulsebay.in" />
        </Field>
        <Field label="Role" hint={ROLE_HINT[role]}><Pills options={ROLE_OPTIONS} value={role} onChange={setRole} /></Field>
        {role === "staff" && <Toggle checked={verifier} onChange={setVerifier} label="KYC verifier" hint="Can open and verify customers' KYC files." />}
        {role === "landlord" && <Field label="Their locations"><LocationPicker locations={locations} value={locs} onChange={setLocs} /></Field>}
        {send.error && send.error.message !== "Cancelled." && <ErrorNote error={send.error} />}
        <p className="text-xs text-ink-3">No email is sent. Tell them to go to Command Centre and sign in with this email — they'll set up an authenticator app the first time.</p>
      </div>
    </Sheet>
  );
}

function EditSheet({ person, current, locations, onClose }: { person: Person; current: string[]; locations: Location[]; onClose: () => void }) {
  const [name, setName] = useState(person.full_name);
  const [role, setRole] = useState<EditRole>(person.role === "landlord" ? "landlord" : "staff");
  const [verifier, setVerifier] = useState(person.kyc_verifier);
  const [locs, setLocs] = useState<string[]>(current);
  const [reason, setReason] = useState("");
  const qc = useQueryClient();
  const toast = useToast();
  const fresh = useFresh();
  const disabled = person.status === "disabled";
  const changed = useMemo(() => name.trim() !== person.full_name || role !== person.role || verifier !== person.kyc_verifier
    || locs.slice().sort().join() !== current.slice().sort().join(), [name, role, verifier, locs, person, current]);
  const done = (msg: string) => { qc.invalidateQueries({ queryKey: ["team"] }); toast(msg); onClose(); };
  const quiet = (e: Error | null) => (!e || e.message === "Cancelled." ? null : e);

  const save = useMutation({
    mutationFn: async () => {
      await fresh();
      await rpc("update_staff", { p_user: person.user_id, p_full_name: name, p_role: role,
        p_kyc_verifier: role === "staff" && verifier, p_location_ids: role === "landlord" ? locs : [], p_reason: reason });
    },
    onSuccess: () => done("Saved"),
  });
  const status = useMutation({
    mutationFn: async () => {
      await fresh();
      await rpc("set_staff_status", { p_user: person.user_id, p_status: disabled ? "active" : "disabled", p_reason: reason });
    },
    onSuccess: () => done(disabled ? "Access turned back on" : "Access turned off"),
  });
  const reset = useMutation({
    mutationFn: async () => { await fresh(); await admin({ action: "reset_authenticator", user_id: person.user_id, reason }); },
    onSuccess: () => done("Authenticator removed. They'll set up a new one at their next sign-in."),
  });
  const err = quiet(save.error ?? status.error ?? reset.error);
  const needReason = reason.trim().length < 3;

  return (
    <Sheet open onClose={onClose} title={person.full_name || person.email}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={!changed || needReason || (role === "landlord" && !locs.length)} onClick={() => save.mutate()}>Save changes</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-3">{person.email}</p>
        <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Role" hint={ROLE_HINT[role]}><Pills options={ROLE_OPTIONS} value={role} onChange={setRole} /></Field>
        {role === "staff" && <Toggle checked={verifier} onChange={setVerifier} label="KYC verifier" hint="Can open and verify customers' KYC files." />}
        {role === "landlord" && <Field label="Their locations"><LocationPicker locations={locations} value={locs} onChange={setLocs} /></Field>}
        <Field label="Reason" hint="Needed for any change here. Kept in the audit log.">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moved to accounts" />
        </Field>
        {err && <ErrorNote error={err} />}
        <div className="border-t border-line pt-4 space-y-2">
          <Button variant={disabled ? "go" : "outline"} className="w-full" busy={status.isPending} disabled={needReason} onClick={() => status.mutate()}>
            <Power className="size-4" /> {disabled ? "Turn access back on" : "Turn off access"}
          </Button>
          <Button variant="ghost" className="w-full" busy={reset.isPending} disabled={needReason}
            onClick={() => { if (confirm(`Remove ${person.full_name || person.email}'s authenticator? They'll set up a new one next time they sign in.`)) reset.mutate(); }}>
            <KeyRound className="size-4" /> Reset authenticator (lost or new phone)
          </Button>
          {needReason && <p className="text-xs text-ink-3 text-center">Enter a reason above to turn access off or on, or to reset the authenticator.</p>}
        </div>
      </div>
    </Sheet>
  );
}
