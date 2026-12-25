export const many = { email: "d'emails", push: 'de push' };

export const percent = (share: number) => `${(share * 100).toFixed(1).replace('.', ',')} %`;

export function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} heures` : `${Math.round(hours / 24)} jours`;
}
