import { useState, type ReactNode } from "react";
import { FileText, Plus } from "lucide-react";
import { Badge, Button, ErrorNote, Field, Input, Pills, Select, Sheet, Spinner } from "../../shared/ui";
import { fmtDate, fmtDateTime, todayIST } from "../../shared/format";
import { files } from "../../shared/supabase";
import { useMe } from "../auth/AuthContext";
import { useAction, useSettings } from "../settings/data";
import { personName, usePeople } from "../leads/data";
import { Part } from "./CustomerPage";
import { entityName, type ContactRow, type CustomerRow, type EntityRow } from "./data";
import {
  FULL_AADHAAR, ID_KINDS, KINDS, PURPOSES, REFUSED, STATES, addDocument, fileProblem, filesMode, isPersonal, kindLabel, sizeText, useDocumentAccess, useDocuments, useFilesAvailable, useProgress,
  type DocumentKind, type DocumentRow, type IdKind, type Purpose,
} from "./documents-data";

type Panel = { add: DocumentRow | null } | { open: DocumentRow } | { accept: DocumentRow } | { reject: DocumentRow } | { remove: DocumentRow } | { who: DocumentRow } | null;
/** What the person may do with the documents now */
type May = { add: boolean; review: boolean; open: boolean; see: boolean };
const REFRESH = ["documents", "customers"];

/** First the newest that hasn't been refused, then the others */
export const inOrder = (docs: DocumentRow[]) => [...docs].sort((a, b) => Number(b.is_latest) - Number(a.is_latest) || Date.parse(b.created_at) - Date.parse(a.created_at) || b.version_no - a.version_no);
/** "Signatory's ID of Example Person" */
const docName = (d: DocumentRow, contacts: ContactRow[]) => { const who = contacts.find((p) => p.id === d.contact_id)?.name; return kindLabel(d.kind) + (who ? ` of ${who}` : ""); };
const ASK_ANOTHER = "Ask for a masked copy or another ID, and delete the email it came with.";

export function Documents({ c, entities, contacts, open }: { c: CustomerRow; entities: EntityRow[]; contacts: ContactRow[]; open: boolean }) {
  const me = useMe();
  const settings = useSettings();
  const list = useDocuments(c.id);
  const on = filesMode(settings.data) !== "off";
  const available = useFilesAvailable(on);
  const [panel, setPanel] = useState<Panel>(null);
  const close = () => setPanel(null);
  const verifier = me.isSuper || me.kyc_verifier;
  const usable = on && available.data === true;
  const may: May = { add: on && open, review: verifier && usable, open: verifier && usable, see: me.isSuper };
  // A document's versions together: first the newest that hasn't been refused, then the others
  const series = [...new Set((list.data ?? []).map((d) => d.series_id))].map((id) => inOrder((list.data ?? []).filter((d) => d.series_id === id)));
  const read = { isLoading: list.isLoading || settings.isLoading, error: list.error ?? settings.error, refetch: () => Promise.all([list.refetch(), settings.refetch(), on && available.refetch()]) };
  const row = (d: DocumentRow, first: boolean) => <Row key={d.id} d={d} kind={docName(d, contacts)} first={first} may={may} on={on} company={entities.length > 1 ? entities.find((e) => e.id === d.entity_id) : undefined} act={setPanel} />;
  return (
    <Part title="Documents" failed="Couldn't load the documents." read={read}
      action={may.add && entities.length > 0 && <Button variant="quiet" onClick={() => setPanel({ add: null })}><Plus className="size-4" /> Add a document</Button>}>
      {!on && <p className="p-4 text-sm text-ink-3">Documents can't be added yet.</p>}
      {on && series.length === 0 && <p className="p-4 text-sm text-ink-3">No documents yet.</p>}
      {on && available.data === false && <p className="p-4 text-sm font-medium text-alert" role="status">Some files are missing from the store, so nothing can be opened or reviewed until they are back. The super admins have been told.</p>}
      {available.error && <div className="p-4 space-y-3"><p className="text-sm">Couldn't check whether files can be opened.</p><Button variant="outline" onClick={() => { void available.refetch(); }}>Try again</Button></div>}
      <ul className="divide-y divide-line">
        {series.map(([head, ...others]) => (
          <li key={head.series_id} className="p-4 text-sm">
            {row(head, true)}
            {others.length > 0 && <details className="mt-3">
              <summary className="cursor-pointer text-ink-3 min-h-9 inline-flex items-center">Other versions ({others.length})</summary>
              <div className="mt-2 space-y-4 border-l-2 border-line pl-3">{others.map((d) => row(d, false))}</div>
            </details>}
          </li>
        ))}
      </ul>
      {on && !verifier && series.length > 0 && <p className="px-4 py-3 text-xs text-ink-3 border-t border-line">Only a KYC verifier or a super admin can open and review documents.</p>}
      {panel && "add" in panel && <AddSheet c={c} entities={entities} contacts={contacts} replaces={panel.add} onClose={close} />}
      {panel && "open" in panel && <OpenSheet d={panel.open} onClose={close} />}
      {panel && "accept" in panel && <AcceptSheet d={panel.accept} person={contacts.find((p) => p.id === panel.accept.contact_id)?.name ?? "this person"} onClose={close} />}
      {panel && "reject" in panel && <RejectSheet d={panel.reject} onClose={close} />}
      {panel && "remove" in panel && <RemoveSheet d={panel.remove} onClose={close} />}
      {panel && "who" in panel && <WhoSheet d={panel.who} onClose={close} />}
    </Part>
  );
}

function Row({ d, kind, first, may, on, company, act }: { d: DocumentRow; kind: string; first: boolean; may: May; on: boolean; company?: EntityRow; act: (p: Panel) => void }) {
  useProgress(d, on);
  const state = STATES[d.state];
  const name = first ? kind : `version ${d.version_no} of ${kind}`;
  const kept = ["review", "accepting", "accepted"].includes(d.state);
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2">
        {first && <><FileText className="size-4 text-ink-3" /><span className="font-medium">{kind}</span></>}
        {(!first || d.version_no > 1) && <span className={first ? "text-ink-3" : "font-medium"}>Version {d.version_no}</span>}
        <Badge tone={state.tone}>{state.label}</Badge>
      </p>
      <p className="text-ink-3 mt-1 [overflow-wrap:anywhere]">{d.file_name} · {sizeText(d.size_bytes)}{d.id_kind && ` · ${ID_KINDS.find((k) => k.value === d.id_kind)!.label}`}{company && <> · {entityName(company)}</>}</p>
      <p className="text-ink-3">Added by {d.added_by_name}, {fmtDate(d.created_at)}{d.state === "accepted" && d.decided_by_name && `. Accepted by ${d.decided_by_name}, ${fmtDate(d.decided_at)}`}</p>
      {d.expires_on && <p className={d.expires_on < todayIST() ? "text-alert" : "text-ink-3"}>{d.expires_on < todayIST() ? "Expired on" : "Valid until"} {fmtDate(d.expires_on)}</p>}
      {d.state === "rejected" && <p className="mt-1">{`${d.reject_reason} (${d.decided_by_name}, ${fmtDate(d.decided_at)})`}</p>}
      {(d.state === "infected" || d.state === "unreadable") && <p className="mt-1">The file was deleted. {d.state === "unreadable" && "It may have a password, or it isn't the type its name says. "}Ask for another one.</p>}
      <p className="flex flex-wrap -ml-4">
        {may.open && kept && <Button variant="quiet" className="h-9" aria-label={`Open ${name}`} onClick={() => act({ open: d })}>Open</Button>}
        {may.review && d.state === "review" && <>
          <Button variant="quiet" className="h-9" aria-label={`Accept ${name}`} onClick={() => act({ accept: d })}>Accept</Button>
          <Button variant="quiet" className="h-9" aria-label={`Reject ${name}`} onClick={() => act({ reject: d })}>Reject</Button>
        </>}
        {may.review && d.state === "accepted" && <Button variant="quiet" className="h-9" aria-label={`Remove ${name}`} onClick={() => act({ remove: d })}>Remove</Button>}
        {may.add && first && !["scanning", "accepting"].includes(d.state) && <Button variant="quiet" className="h-9" aria-label={`Add a new version of ${kind}`} onClick={() => act({ add: d })}>New version</Button>}
        {may.see && <Button variant="quiet" className="h-9" aria-label={`Who opened ${name}`} onClick={() => act({ who: d })}>Who opened it</Button>}
      </p>
    </div>
  );
}

/** What the checklist asked for: the kind, the company, and the person where each has their own (17) */
type Wanted = { kind: DocumentKind; entity: string; contact: string | null };
export function AddSheet({ c, entities, contacts, replaces, wanted, onClose }: { c: CustomerRow; entities: EntityRow[]; contacts: ContactRow[]; replaces: DocumentRow | null; wanted?: Wanted; onClose: () => void }) {
  const fixed = replaces ?? wanted;
  const [kind, setKind] = useState<DocumentKind | "">(fixed?.kind ?? "");
  const [entity, setEntity] = useState(replaces?.entity_id ?? wanted?.entity ?? (entities.find((e) => e.is_main) ?? entities[0]).id);
  const [file, setFile] = useState<File | null>(null);
  const [idKind, setIdKind] = useState<IdKind | null>(null);
  const [given, setGiven] = useState(false);
  const [masked, setMasked] = useState(false);
  const known = replaces?.contact_id ?? wanted?.contact ?? null;
  const signers = contacts.filter((p) => !p.left_on && p.entity_id === entity);
  const [picked, setPicked] = useState(signers.length === 1 ? signers[0].id : "");
  const personal = !!kind && isPersonal(kind), needsId = kind === "signatory_id", aadhaar = needsId && idKind === "masked_aadhaar";
  const contact = known ?? picked, person = contacts.find((p) => p.id === contact);
  const problem = file && fileProblem(file);
  const answered = !personal || (!!contact && given && (!needsId || !!idKind) && (!aadhaar || masked));
  const save = useAction(() => addDocument({ customer: c.id, entity, kind: kind as DocumentKind, replaces: replaces?.id ?? null, ...(personal && { person: { contact, id_kind: needsId ? idKind : null, given, masked: aadhaar && masked } }) }, file!),
    { refresh: REFRESH, done: "Added. It is being scanned for viruses.", onDone: onClose });
  const what = fixed && kindLabel(fixed.kind) + (known && person ? ` of ${person.name}` : "");
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={replaces ? `New version: ${what}` : wanted ? `Add: ${what}` : "Add a document"} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={!kind || !file || !!problem || !answered} onClick={() => save.mutate(undefined)}>Add</Button>
    </>}>
      <div className="space-y-4">
        {!fixed && <Field label="What is it?" hint="A signatory's own papers are added from the Onboarding card.">
          <Select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
            <option value="" disabled>Choose</option>
            {KINDS.filter((k) => !isPersonal(k.value) && (k.value !== "partnership_deed" || entities.find((e) => e.id === entity)?.company_type === "partnership")).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </Select>
        </Field>}
        {!fixed && entities.length > 1 && <Field label="Company"><Select value={entity} onChange={(e) => setEntity(e.target.value)}>
          {entities.map((e) => <option key={e.id} value={e.id}>{entityName(e)}</option>)}
        </Select></Field>}
        {personal && !known && (signers.length === 0
          ? <p className="text-sm">Nobody signs for this company yet. Add a signatory under Contacts first.</p>
          : <Field label="Whose is it?"><Select value={picked} onChange={(e) => { setPicked(e.target.value); setGiven(false); }}>
            <option value="">Pick someone</option>{signers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select></Field>)}
        {needsId && <Field label="Which ID is it?" hint="Any one of these will do."><Pills options={ID_KINDS} value={idKind} onChange={(k) => { setIdKind(k); setMasked(false); }} /></Field>}
        {aadhaar && <p className="text-sm text-ink-2">Only a copy with the first 8 digits hidden. If the full number shows, don't add it: {ASK_ANOTHER.charAt(0).toLowerCase() + ASK_ANOTHER.slice(1)}</p>}
        <Field label="File" hint="PDF, JPG or PNG, up to 10 MB, without a password." error={problem}>
          <Input type="file" accept="application/pdf,image/jpeg,image/png" className="py-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        {personal && person && <Tick on={given} set={setGiven}>{person.name} gave this to us for this purpose.</Tick>}
        {aadhaar && <Tick on={masked} set={setMasked}>This copy is masked: only the last 4 digits show.</Tick>}
        {replaces && <p className="text-sm text-ink-2">Version {replaces.version_no} stays in the list.</p>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

const Tick = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ReactNode }) => (
  <label className="flex items-start gap-2 text-sm cursor-pointer min-h-11 md:min-h-9"><input type="checkbox" className="mt-1" checked={on} onChange={(e) => set(e.target.checked)} /><span>{children}</span></label>
);

function OpenSheet({ d, onClose }: { d: DocumentRow; onClose: () => void }) {
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [words, setWords] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const open = useAction(async () => {
    const { url } = await files<{ url: string }>({ action: "open", id: d.id, purpose, words: purpose === "other" ? words.trim() : "" });
    const tab = window.open(url, "_blank");
    if (tab) { tab.opener = null; onClose(); } else setLink(url);
  }, { fresh: true, refresh: ["documents"] });
  return (
    <Sheet open onClose={onClose} busy={open.isPending} title={`Open: ${kindLabel(d.kind)}`} footer={<>
      <Button variant="outline" disabled={open.isPending} onClick={onClose}>{link ? "Close" : "Cancel"}</Button>
      {!link && <Button busy={open.isPending} disabled={!purpose || (purpose === "other" && !words.trim())} onClick={() => open.mutate(undefined)}>Open</Button>}
    </>}>
      {link ? (
        <p className="text-sm">Your browser stopped the new tab. <a className="text-pulse underline" href={link} target="_blank" rel="noopener noreferrer" onClick={onClose}>Open the document</a> within a minute; after that, start again.</p>
      ) : (
        <div className="space-y-4">
          <Field label="Why are you opening it?" hint="Your name, the time and the reason are recorded."><Pills options={PURPOSES} value={purpose} onChange={setPurpose} /></Field>
          {purpose === "other" && <Field label="Say why"><Input value={words} maxLength={200} onChange={(e) => setWords(e.target.value)} /></Field>}
          <ErrorNote error={open.error} />
        </div>
      )}
    </Sheet>
  );
}

/** A person's paper is accepted only with what the verifier checked on it (17 FR-4). The number on it is never typed */
function AcceptSheet({ d, person, onClose }: { d: DocumentRow; person: string; onClose: () => void }) {
  const personal = isPersonal(d.kind), expires = d.id_kind === "passport" || d.id_kind === "driving_licence", aadhaar = d.id_kind === "masked_aadhaar";
  const [matches, setMatches] = useState(false);
  const [masked, setMasked] = useState(false);
  const [day, setDay] = useState("");
  const expired = !!day && day < todayIST();
  const checks = personal ? { name_matches: matches, expires_on: expires ? day : null, masked: aadhaar && masked } : {};
  const save = useAction(() => files({ action: "accept", id: d.id, ...checks }), { fresh: true, refresh: REFRESH, done: "Document accepted", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`Accept: ${kindLabel(d.kind)}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={personal && (!matches || (expires && (!day || expired)) || (aadhaar && !masked))} onClick={() => save.mutate(undefined)}>Accept</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">It is filed and copied to the backup. A new version can replace it. It can be removed only if it shows a full Aadhaar number.</p>
        {personal && <Tick on={matches} set={setMatches}>The name on it matches {person}.</Tick>}
        {expires && <Field label="Expires on" error={expired ? "This has expired. Reject it and ask for a valid one." : null}><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field>}
        {aadhaar && <><Tick on={masked} set={setMasked}>I checked that only the last 4 digits show.</Tick>
          <p className="text-sm text-ink-2">If the full number shows, reject it. The copy is deleted at once.</p></>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function RejectSheet({ d, onClose }: { d: DocumentRow; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const save = useAction(() => files({ action: "reject", id: d.id, reason: reason.trim() }), { fresh: true, refresh: REFRESH, done: "Document rejected", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`Reject: ${kindLabel(d.kind)}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Reject</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">The file is deleted at once and can't be brought back. The record and your reason stay.</p>
        <Field label="Reason" hint="Say what is wrong with it. Don't write ID or account numbers here."><Input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
        <Button variant="outline" onClick={() => setReason(FULL_AADHAAR)}>{FULL_AADHAAR}</Button>
        {reason === FULL_AADHAAR && <p className="text-sm text-ink-2">{ASK_ANOTHER}</p>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

/** An accepted copy that shows a full Aadhaar number goes at once. Every other accepted paper is kept (17 FR-4b) */
function RemoveSheet({ d, onClose }: { d: DocumentRow; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [reason, setReason] = useState("");
  const save = useAction(() => files({ action: "undo", id: d.id, full_aadhaar: full, reason: reason.trim() }), { fresh: true, refresh: REFRESH, done: "Document removed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`Remove: ${kindLabel(d.kind)}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={!full || reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Remove</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">An accepted document can be removed only for this. The file is deleted at once and can't be brought back. The record and your reason stay.</p>
        <Tick on={full} set={setFull}>{FULL_AADHAAR}.</Tick>
        <Field label="Reason" hint="Say how it was noticed. Don't write the number here."><Input value={reason} maxLength={900} onChange={(e) => setReason(e.target.value)} /></Field>
        <p className="text-sm text-ink-2">The locked backup keeps its own copy for about 90 days, and nobody can delete it sooner. The app can't open that copy.</p>
        {full && <p className="text-sm text-ink-2">{ASK_ANOTHER}</p>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function WhoSheet({ d, onClose }: { d: DocumentRow; onClose: () => void }) {
  const access = useDocumentAccess(d.id);
  const people = usePeople();
  return (
    <Sheet open onClose={onClose} title={`Who opened: ${kindLabel(d.kind)}, version ${d.version_no}`}>
      {access.isPending ? <Spinner /> : access.error ? <div className="space-y-3"><p className="text-sm font-medium">Couldn't load who opened it.</p><Button variant="outline" onClick={() => { void access.refetch(); }}>Try again</Button></div>
        : access.data.length === 0 ? <p className="text-sm text-ink-3">Nobody has opened it.</p> : (
          <ul className="divide-y divide-line text-sm">{access.data.map((a) => (
            <li key={a.id} className="py-2.5">
              <p><span className="font-medium">{personName(people.data, a.person_id)}</span> {a.result === "allowed" ? "opened it" : `was refused: ${REFUSED[a.result] ?? a.result}`}</p>
              <p className="text-ink-3 break-words">{[PURPOSES.find((p) => p.value === a.purpose)?.label, a.words].filter(Boolean).join(": ")}{a.purpose && " · "}{fmtDateTime(a.at)}</p>
            </li>
          ))}</ul>
        )}
    </Sheet>
  );
}
