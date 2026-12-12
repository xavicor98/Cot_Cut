const dayLabels = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const minuteOfDay = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function openingAt(now, { timeZone, week, exceptions }) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const parts = Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]));
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  const knownExceptions = Object.keys(exceptions);
  const daysToCheck = 8 + knownExceptions.length;

  for (let offset = 0; offset < daysToCheck; offset += 1) {
    const date = new Date(day + offset * 86_400_000);
    const weekday = date.getUTCDay();
    const dateKey = date.toISOString().slice(0, 10);
    const intervals = [...(exceptions[dateKey] ?? week[weekday] ?? [])].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [from, to] of intervals) {
      if (offset === 0 && minutes >= minuteOfDay(from) && minutes < minuteOfDay(to)) {
        return { open: true, detail: "Hasta las " + to };
      }
      if (offset > 0 || minutes < minuteOfDay(from)) {
        const label = offset === 0 ? "hoy" : offset === 1 ? "mañana" : dayLabels[weekday];
        return { open: false, detail: "Abre " + label + " a las " + from };
      }
    }
  }
  return { open: false, detail: "Consulta la próxima apertura por teléfono" };
}
