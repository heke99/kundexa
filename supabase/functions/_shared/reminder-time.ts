export function localMinutes(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

function clockMinutes(clock: string) {
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

export function inQuietHours(date: Date, timezone: string, start: string, end: string) {
  const current = localMinutes(date, timezone);
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  // Samma tid i båda fälten är ingen tyst tid. Utan raden var hela dygnet tyst
  // och ingen påminnelse gick någonsin ut.
  if (from === to) return false;
  return from < to ? current >= from && current < to : current >= from || current < to;
}

/**
 * Sekunder kvar tills den tysta tiden är slut, räknat på väggklockan i `timezone`.
 *
 * Natten då klockan ställs om blir det en timme fel. Hamnar försöket för tidigt
 * är det fortfarande tyst tid, och då räknas en ny väntan ut.
 */
export function secondsUntilQuietHoursEnd(date: Date, timezone: string, end: string) {
  const minutes = (clockMinutes(end) - localMinutes(date, timezone) + 1_440) % 1_440;
  return Math.max(1, minutes * 60 - date.getUTCSeconds());
}
