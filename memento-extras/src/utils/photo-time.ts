export function localDateWithOffset(dateTimeOriginal: string, localDateTime: string | null): string {
  const utc = Date.parse(dateTimeOriginal);
  const local = localDateTime === null ? Number.NaN : Date.parse(localDateTime);
  if (Number.isNaN(utc) || Number.isNaN(local)) return dateTimeOriginal;
  const minutes = Math.round((local - utc) / 60_000);
  if (Math.abs(minutes) > 18 * 60) return dateTimeOriginal;
  const sign = minutes < 0 ? "-" : "+";
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0");
  const rest = String(Math.abs(minutes) % 60).padStart(2, "0");
  return `${new Date(local).toISOString().slice(0, -1)}${sign}${hours}:${rest}`;
}
