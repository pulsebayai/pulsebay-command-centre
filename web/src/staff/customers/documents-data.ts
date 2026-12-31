import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RpcError, files, must, rpc, supabase } from "../../shared/supabase";

export type DocumentKind = "incorporation" | "entity_pan" | "gst" | "udyam" | "signing_authority" | "partnership_deed" | "company_other" | PersonKind;
/** Papers that belong to one person (17) */
export type PersonKind = "signatory_id" | "address_proof" | "proprietor_pan";
export type IdKind = "passport" | "voter_id" | "driving_licence" | "masked_aadhaar";
export type DocumentState = "uploading" | "scanning" | "review" | "accepting" | "accepted" | "rejected" | "infected" | "unreadable" | "unfinished";
/** Every document_overview column */
export type DocumentRow = {
  id: string; customer_id: string; entity_id: string; area: string; kind: DocumentKind; series_id: string; version_no: number; replaces: string | null; state: DocumentState;
  file_name: string; content_type: string; size_bytes: number; created_by: string; created_at: string; added_by_name: string;
  decided_at: string | null; decided_by_name: string | null; reject_reason: string | null; is_latest: boolean;
  contact_id: string | null; id_kind: IdKind | null; expires_on: string | null; name_matched: boolean | null; masked_checked: boolean | null;
};
export type Purpose = "verification" | "agreement" | "client_request" | "audit" | "other";
export type AccessRow = { id: number; person_id: string; purpose: Purpose | null; words: string | null; result: string; at: string };

/** Every kind. The mailer repeats these words (render.ts) */
export const KINDS: { value: DocumentKind; label: string }[] = [
  { value: "incorporation", label: "Incorporation certificate" }, { value: "entity_pan", label: "Company PAN" }, { value: "gst", label: "GST certificate" },
  { value: "udyam", label: "Udyam certificate" }, { value: "signing_authority", label: "Signing authority" }, { value: "partnership_deed", label: "Partnership deed" }, { value: "company_other", label: "Other company paper" },
  { value: "signatory_id", label: "Signatory's ID" }, { value: "address_proof", label: "Address proof" }, { value: "proprietor_pan", label: "Proprietor's PAN" },
];
export const isPersonal = (k: DocumentKind): k is PersonKind => k === "signatory_id" || k === "address_proof" || k === "proprietor_pan";
/** Any one will do, so Aadhaar comes last and nobody is asked for it in particular (17 FR-4a) */
export const ID_KINDS: { value: IdKind; label: string }[] = [
  { value: "passport", label: "Passport" }, { value: "voter_id", label: "Voter ID" }, { value: "driving_licence", label: "Driving licence" }, { value: "masked_aadhaar", label: "Masked Aadhaar" },
];
export const FULL_AADHAAR = "It shows a full Aadhaar number";
export const kindLabel = (k: DocumentKind) => KINDS.find((x) => x.value === k)?.label ?? "Document";
export const PURPOSES: { value: Purpose; label: string }[] = [
  { value: "verification", label: "Verification" }, { value: "agreement", label: "Agreement" }, { value: "client_request", label: "Client request" },
  { value: "audit", label: "Audit or legal" }, { value: "other", label: "Other" },
];
export const STATES: Record<DocumentState, { label: string; tone: "grey" | "blue" | "green" | "amber" | "red" }> = {
  uploading: { label: "Uploading", tone: "grey" }, scanning: { label: "Being scanned", tone: "grey" }, review: { label: "Waiting for review", tone: "amber" },
  accepting: { label: "Accepted, being filed", tone: "green" }, accepted: { label: "Accepted", tone: "green" }, rejected: { label: "Rejected", tone: "red" },
  infected: { label: "Not accepted: a virus was found", tone: "red" }, unreadable: { label: "Couldn't be read", tone: "red" }, unfinished: { label: "The upload didn't finish", tone: "grey" },
};
export const REFUSED: Record<string, string> = {
  not_a_verifier: "not a KYC verifier", files_off: "files were switched off", code_not_fresh: "no recent authenticator code", purpose_needed: "no purpose given",
  document_not_ready: "the document wasn't ready", files_unavailable: "files were missing from the store", too_many_opened: "20 opened within the hour",
};
const MOVING: DocumentState[] = ["uploading", "scanning", "accepting"];

export const filesMode = (settings: Record<string, unknown> | undefined) => (settings?.files_mode === "test" || settings?.files_mode === "on" ? settings.files_mode : "off");

export const useDocuments = (customer: string) => useQuery({
  queryKey: ["documents", "list", customer],
  queryFn: async () => must(await supabase.from("document_overview").select("*").eq("customer_id", customer)
    .order("created_at", { ascending: false }).order("id")) as DocumentRow[],
});
/** False while an accepted file is missing from the store */
export const useFilesAvailable = (enabled: boolean) => useQuery({ queryKey: ["documents", "available"], enabled, queryFn: () => rpc<boolean>("files_available") });
export const useDocumentAccess = (id: string) => useQuery({
  queryKey: ["documents", "access", id],
  queryFn: async () => must(await supabase.from("document_access").select("id,person_id,purpose,words,result,at").eq("document_id", id)
    .order("id", { ascending: false }).limit(200)) as AccessRow[],
});

/** Asks how a document that is still moving is doing. The list is read again only when it has moved on */
export function useProgress(d: DocumentRow, enabled: boolean) {
  const qc = useQueryClient();
  const moving = enabled && MOVING.includes(d.state);
  const { data } = useQuery({
    queryKey: ["documents", "status", d.id, d.state], enabled: moving, staleTime: 0, gcTime: 0,
    refetchInterval: (q) => (q.state.dataUpdateCount < 30 ? 4_000 : 30_000),
    queryFn: async () => (await files<{ state: DocumentState }>({ action: "status", id: d.id })).state,
  });
  useEffect(() => {
    if (moving && data && data !== d.state) {
      void qc.invalidateQueries({ queryKey: ["documents", "list"] });
      void qc.invalidateQueries({ queryKey: ["customers"] });   // its history
    }
  }, [moving, data, d.state, qc]);
}

export const MOST_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
/** The file's type, from its name when the computer doesn't say */
export const typeOf = (f: File) => f.type || TYPES[f.name.split(".").pop()?.toLowerCase() ?? ""] || "";
/** What is wrong with a file before it is sent; null when nothing is */
export function fileProblem(f: File): string | null {
  if (!Object.values(TYPES).includes(typeOf(f))) return "Choose a PDF, JPG or PNG file.";
  if (f.size === 0) return "This file is empty.";
  return f.size > MOST_BYTES ? "This file is larger than 10 MB." : null;
}
export const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Whose paper it is, which ID, and the two ticks. An ID number is never asked for */
export type PersonFacts = { contact: string; id_kind: IdKind | null; given: boolean; masked: boolean };
/** Registers the document, then sends the file straight to the store with the form that was made for it. The form lasts a minute */
export async function addDocument({ person, ...p }: { customer: string; entity: string; kind: DocumentKind; replaces: string | null; person?: PersonFacts }, file: File) {
  const type = typeOf(file);
  const form = await files<{ url: string; fields: Record<string, string> }>({ action: "start", ...p, file_name: file.name.slice(-200), type, size: file.size, ...person });
  const body = new FormData();
  for (const [k, v] of Object.entries(form.fields)) body.append(k, v);
  body.append("file", file);   // S3 reads nothing after the file
  const sent = await fetch(form.url, { method: "POST", body }).catch(() => null);
  if (!sent?.ok) throw new RpcError("The upload didn't go through. Check your internet and try again.");
}
