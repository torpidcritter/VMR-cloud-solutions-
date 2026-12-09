/**
 * Form definitions shared by the browser (instant validation) and the
 * server (authoritative validation). Keep both in sync by using only this.
 */
import { services } from "@/content/services";
import { recruitmentServices } from "@/content/recruitment";
import { defaultSiteRoles, positionChoices } from "@/lib/site-roles";

export const recruitmentServiceOptions = recruitmentServices.map((s) => s.title);
export const technologyServiceOptions = services.map((s) => s.title);
export const serviceOptions = [...recruitmentServiceOptions, ...technologyServiceOptions, "Other / Not sure"];

export const requirementOptions = [
  "Hire SAP contractors",
  "Hire permanent SAP staff",
  "Staff an SAP project or team",
  "New project or solution",
  "Enhancing an existing system",
  "Team augmentation / staffing",
  "Ongoing support & maintenance",
  "Consultation / advice",
  "Other",
];

/** The built-in choices; the live ones come from the admin panel (Website roles). */
export const positionOptions = positionChoices(defaultSiteRoles());

export const experienceOptions = ["Fresher / Student", "Less than 1 year", "1–3 years", "3–5 years", "5–8 years", "8+ years"];

// 4 MB: Vercel rejects request bodies above 4.5 MB.
export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+()\-\s\d]{7,20}$/;

export type Errors = Record<string, string>;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function validateEnquiry(input: Record<string, unknown>) {
  const data = {
    name: str(input.name),
    company: str(input.company),
    email: str(input.email),
    phone: str(input.phone),
    service: str(input.service),
    requirement: str(input.requirement),
    message: str(input.message),
  };
  const errors: Errors = {};
  if (data.name.length < 2) errors.name = "Please enter your name.";
  if (data.name.length > 100) errors.name = "Name is too long.";
  if (data.company.length > 120) errors.company = "Company name is too long.";
  if (!EMAIL_RE.test(data.email)) errors.email = "Please enter a valid email address.";
  if (!PHONE_RE.test(data.phone)) errors.phone = "Please enter a valid contact number.";
  if (data.service && !serviceOptions.includes(data.service)) errors.service = "Please choose a service from the list.";
  if (!data.service) errors.service = "Please choose the service you're interested in.";
  if (data.requirement && !requirementOptions.includes(data.requirement)) errors.requirement = "Please choose an option from the list.";
  if (data.message.length < 10) errors.message = "Please tell us a little more (at least 10 characters).";
  if (data.message.length > 4000) errors.message = "Message is too long (maximum 4000 characters).";
  return { data, errors };
}

/**
 * `fixedPosition` is set when applying to a specific job opening: the
 * position is then that opening's title instead of one of the career areas.
 * `positions` is the current list from the admin panel.
 */
export function validateApplication(
  input: Record<string, unknown>,
  file?: { size: number; type: string; name: string } | null,
  opts: { fixedPosition?: string; positions?: readonly string[] } = {},
) {
  const data = {
    fullName: str(input.fullName),
    email: str(input.email),
    phone: str(input.phone),
    position: str(input.position),
    experience: str(input.experience),
    message: str(input.message),
    consent: input.consent === "yes" || input.consent === "on" || input.consent === true,
  };
  const errors: Errors = {};
  if (data.fullName.length < 2) errors.fullName = "Please enter your full name.";
  if (data.fullName.length > 100) errors.fullName = "Name is too long.";
  if (!EMAIL_RE.test(data.email)) errors.email = "Please enter a valid email address.";
  if (!PHONE_RE.test(data.phone)) errors.phone = "Please enter a valid phone number.";
  if (opts.fixedPosition !== undefined) data.position = opts.fixedPosition;
  else if (!(opts.positions ?? positionOptions).includes(data.position)) errors.position = "Please choose the position you're applying for.";
  if (!experienceOptions.includes(data.experience)) errors.experience = "Please choose your experience.";
  if (data.message.length > 3000) errors.message = "Message is too long (maximum 3000 characters).";
  if (!file || file.size === 0) errors.resume = "Please attach your resume.";
  else if (file.size > RESUME_MAX_BYTES) errors.resume = "Resume must be 4 MB or smaller.";
  else if (!RESUME_TYPES[file.type] && !/\.(pdf|docx?)$/i.test(file.name)) errors.resume = "Please upload a PDF or Word document.";
  if (!data.consent) errors.consent = "Please confirm you agree to us processing your details.";
  return { data, errors };
}

/** A random id for one form submission, so a retry or double click is saved once. */
export function newSubmissionId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
