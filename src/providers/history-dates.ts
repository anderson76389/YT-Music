const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function localDate(year: number, month: number, day: number): Date | undefined {
  const date = new Date(year, month, day, 12);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : undefined;
}

function formatDay(date: Date, now: Date): string {
  const today = localDate(now.getFullYear(), now.getMonth(), now.getDate())!;
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.getTime() === today.getTime()) return "Aujourd’hui";
  if (date.getTime() === yesterday.getTime()) return 'Hier';
  const text = DAYS[date.getDay()] + ' ' + date.getDate() + ' ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear();
  return text[0].toUpperCase() + text.slice(1);
}

/** Convert only native labels that unambiguously denote a calendar day.
 * A week/month bucket contains multiple days: don't fabricate listen dates. */
export function formatHistoryDate(label: string, now = new Date(), datetime?: string): string | undefined {
  const normalized = label.trim().toLocaleLowerCase('fr').replace(/[’']/g, "'").replace(/\s+/g, ' ');
  if (normalized === "aujourd'hui" || normalized === 'today') return "Aujourd’hui";
  if (normalized === 'hier' || normalized === 'yesterday') return 'Hier';

  let date: Date | undefined;
  const rawDate = datetime ?? normalized;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate);
  if (iso) date = localDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  if (!date && /^\d{4}-\d{2}-\d{2}T/i.test(rawDate)) {
    const timestamp = new Date(rawDate);
    if (Number.isFinite(timestamp.getTime())) date = localDate(timestamp.getFullYear(), timestamp.getMonth(), timestamp.getDate());
  }
  const days = /^(?:il y a (\d+) jours?|([0-9]+) days? ago)$/.exec(normalized);
  if (!date && days) {
    const n = Number(days[1] ?? days[2]);
    if (Number.isSafeInteger(n) && n >= 0 && n <= 36600) {
      date = localDate(now.getFullYear(), now.getMonth(), now.getDate());
      date?.setDate(date.getDate() - n);
    }
  }
  const explicit = /^(?:(?:dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)[ ,]+)?(\d{1,2})(?:er)? ([\p{L}]+) (\d{4})$/u.exec(normalized);
  if (!date && explicit) {
    const month = MONTHS.indexOf(explicit[2]);
    if (month >= 0) date = localDate(Number(explicit[3]), month, Number(explicit[1]));
  }
  return date && Number.isFinite(date.getTime()) ? formatDay(date, now) : undefined;
}
