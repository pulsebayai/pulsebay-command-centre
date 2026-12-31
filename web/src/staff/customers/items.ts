/** The items of the onboarding checklist, as shown everywhere. The mailer repeats these words (render.ts) */
export type ChecklistItem = "company_type" | "company_details" | "incorporation" | "entity_pan" | "proprietor_pan" | "partnership_deed" | "signatory_id"
  | "signing_authority" | "address_proof" | "reference" | "gst" | "udyam";
export const ITEM_LABEL: Record<ChecklistItem, string> = {
  company_type: "Company type", company_details: "Company details", incorporation: "Incorporation certificate", entity_pan: "Company PAN", proprietor_pan: "Proprietor's PAN",
  partnership_deed: "Partnership deed", signatory_id: "Signatory's ID", signing_authority: "Signing authority", address_proof: "Address proof", reference: "Local reference contact",
  gst: "GST certificate", udyam: "Udyam certificate",
};
