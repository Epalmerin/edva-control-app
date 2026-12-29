export const CREDENTIAL_ROLES = ["ADMIN", "RH"] as const;
export const CREDENTIAL_START = "2027-01-01";
export const CREDENTIAL_END = "2027-12-31";
export const MAX_CREDENTIAL_PHOTO_BYTES = 2 * 1024 * 1024;
export const CARD_WIDTH = 155.52; // 5.486 cm, measured from the previous printed template
export const CARD_HEIGHT = 252.48; // 8.907 cm
export type CredentialRole = "PROMOTOR" | "PROMOTORA";
export type CredentialProfile = {
  id: string; name: string | null; first_name: string | null;
  paternal_last_name: string | null; maternal_last_name: string | null;
  rfc: string | null; nss: string | null; sex: string | null;
};
export type CredentialStore = { id: string; name: string; brand_name: string | null };
export type CredentialFields = {
  firstLine: string; secondLine: string; role: CredentialRole;
  storeName: string; brand: string; rfc: string; nss: string;
  start: string; end: string;
};
export const clean = (v: unknown) => typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
export const credentialAuthorized = (actor: { role?: string | null; active?: boolean } | null) =>
  actor?.active === true && (actor.role === "ADMIN" || actor.role === "RH");
export const validUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const dateValid = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
};
export const formatCredentialDate = (value: string) => value.split("-").reverse().join("/");
const nameTokens = (v: string) => clean(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/\s+/).filter(Boolean).sort().join("|");
export function fullCredentialName(p: CredentialProfile) {
  const structured = [p.first_name, p.paternal_last_name, p.maternal_last_name].map(clean).filter(Boolean).join(" ");
  return clean(p.first_name) && (clean(p.paternal_last_name) || clean(p.maternal_last_name)) ? structured : clean(p.name) || structured;
}
export function suggestedName(p: CredentialProfile) {
  const first = clean(p.first_name);
  const last = [p.paternal_last_name, p.maternal_last_name].map(clean).filter(Boolean).join(" ");
  if (first && last) return { firstLine: first.toUpperCase(), secondLine: last.toUpperCase() };
  const pieces = fullCredentialName(p).split(" ");
  const middle = Math.ceil(pieces.length / 2);
  return { firstLine: pieces.slice(0,middle).join(" ").toUpperCase(), secondLine: pieces.slice(middle).join(" ").toUpperCase() };
}
export function credentialFields(p: CredentialProfile, store: CredentialStore, input: Record<string, unknown>): CredentialFields {
  const firstLine = clean(input.firstLine).toUpperCase();
  const secondLine = clean(input.secondLine).toUpperCase();
  if (!firstLine || firstLine.length > 70 || secondLine.length > 70 ||
      nameTokens(firstLine + " " + secondLine) !== nameTokens(fullCredentialName(p))) {
    throw new Error("El nombre debe coincidir con el expediente; puedes cambiar el orden de sus líneas.");
  }
  const role = clean(input.role);
  if (role !== "PROMOTOR" && role !== "PROMOTORA") throw new Error("Selecciona el puesto.");
  const rfc = (clean(p.rfc) || clean(input.rfc)).toUpperCase();
  const nss = clean(p.nss) || clean(input.nss);
  if (!/^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/.test(rfc)) throw new Error("RFC de persona física incompleto o inválido. Verifica el expediente.");
  if (!/^\d{11}$/.test(nss)) throw new Error("NSS incompleto o inválido. Debe tener 11 dígitos.");
  const start = clean(input.start), end = clean(input.end);
  if (!dateValid(start) || !dateValid(end) || end < start) throw new Error("Revisa las fechas de ingreso y vigencia de la credencial.");
  const brand = (clean(store.brand_name) || clean(input.brand)).toUpperCase();
  if (!brand || brand.length > 70 || !clean(store.name) || store.name.length > 100) throw new Error("Completa marca y unidad de la credencial.");
  return {firstLine,secondLine,role,storeName:store.name.toUpperCase(),brand,rfc,nss,start,end};
}
