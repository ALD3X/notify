/** Sépare "Ma Boutique <no-reply@boutique.fr>" : SendGrid veut le nom à part. */
export function parseSender(from: string): { email: string; name?: string } {
  const match = from.match(/^(.*)<(.+)>$/);
  if (!match) return { email: from.trim() };
  const [, name, email] = match.map((part) => part.trim());
  return name ? { email, name } : { email };
}

export function formatSender(name: string, email: string): string {
  const label = name.replace(/\s+/g, ' ').trim();
  return label ? `${label} <${email}>` : email;
}
