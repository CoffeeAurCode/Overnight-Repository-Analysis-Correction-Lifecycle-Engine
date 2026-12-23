// Text that must reach no log, report or pull request even though it is not one of our own secrets.

/** Groq's rate-limit messages name the organisation (`org_01...`). That id is nobody else's business. */
export function hideOrgIds(text: string): string {
  return text.replace(/(?<![A-Za-z0-9])org_[A-Za-z0-9]+/g, "org_[hidden]");
}
