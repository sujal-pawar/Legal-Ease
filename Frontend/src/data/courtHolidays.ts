// Supreme Court of India holiday calendar, one entry per year.
// To add a year: copy the official calendar the Court publishes (usually in Nov/Dec for the next year)
// and set `provisional: false`. Dates are YYYY-MM-DD; `end` is the last holiday day (inclusive).

export interface CourtClosure {
  title: string;
  start: string;
  end?: string;
}

export interface CourtYear {
  holidays: CourtClosure[];
  partialWorkingDays: CourtClosure[];
  notes: string[];
  /** True when the year only has fixed-date holidays and still needs the official list */
  provisional?: boolean;
}

export const COURT_CALENDAR: Record<number, CourtYear> = {
  2026: {
    holidays: [
      { title: 'New Year Holiday', start: '2026-01-01', end: '2026-01-02' },
      { title: 'Makar Sankranti/Magh Bihu/Pongal', start: '2026-01-14' },
      { title: 'Republic Day', start: '2026-01-26' },
      { title: 'Holi Holidays', start: '2026-03-02', end: '2026-03-07' },
      { title: 'Id-ul-Fitr', start: '2026-03-21' },
      { title: 'Ram Navami', start: '2026-03-26' },
      { title: 'Mahavir Jayanti', start: '2026-03-31' },
      { title: 'Good Friday', start: '2026-04-03' },
      { title: 'Buddha Purnima', start: '2026-05-01' },
      { title: 'Id-ul-Zuha (Bakrid)', start: '2026-05-27' },
      { title: 'Muharram', start: '2026-06-26' },
      { title: 'Independence Day', start: '2026-08-15' },
      { title: 'Janmashtami', start: '2026-09-04' },
      { title: 'Ganesh Chaturthi', start: '2026-09-14' },
      { title: 'Mahatma Gandhi Birthday', start: '2026-10-02' },
      { title: 'Dussehra Holidays', start: '2026-10-19', end: '2026-10-24' },
      { title: 'Diwali Holidays', start: '2026-11-09', end: '2026-11-14' },
      { title: 'Guru Nanak Birthday', start: '2026-11-24' },
      { title: 'Christmas & New Year Holidays', start: '2026-12-21', end: '2026-12-31' },
    ],
    partialWorkingDays: [
      { title: 'Partial Court Working (Summer Vacation)', start: '2026-06-01', end: '2026-07-12' },
    ],
    notes: [
      'Partial Court working days (Summer Vacation): June 1 - July 12, 2026',
      'The Court will remain closed during Christmas/New Year holidays (Dec 21, 2026 - Jan 1, 2027)',
    ],
  },

  // PROVISIONAL: only fixed-date national holidays. Festival dates (Holi, Id, Diwali, etc.) and the
  // summer vacation change every year; replace this with the official 2027 calendar when it's published.
  2027: {
    provisional: true,
    holidays: [
      { title: 'New Year Holiday', start: '2027-01-01' },
      { title: 'Republic Day', start: '2027-01-26' },
      { title: 'Independence Day', start: '2027-08-15' },
      { title: 'Mahatma Gandhi Birthday', start: '2027-10-02' },
      { title: 'Christmas', start: '2027-12-25' },
    ],
    partialWorkingDays: [],
    notes: [],
  },
};

/** Calendar data for a year, or undefined if nobody has added it yet. */
export const getCourtYear = (year: number): CourtYear | undefined => COURT_CALENDAR[year];

/** True if the date falls on a listed holiday (any year that has data). */
export const isCourtHoliday = (date: Date): boolean => {
  const year = getCourtYear(date.getFullYear());
  if (!year) return false;
  const day = toLocalISODate(date);
  return year.holidays.some((h) => day >= h.start && day <= (h.end ?? h.start));
};

/** YYYY-MM-DD in the browser's own time zone (toISOString would use UTC and can shift the day). */
export const toLocalISODate = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** FullCalendar treats `end` as exclusive for all-day events, so add one day to inclusive ends. */
export const toCalendarEnd = (inclusiveEnd?: string): string | undefined => {
  if (!inclusiveEnd) return undefined;
  const [y, m, d] = inclusiveEnd.split('-').map(Number);
  return toLocalISODate(new Date(y, m - 1, d + 1));
};
