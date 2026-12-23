// Every price on the site, decided by the owner on 2026-12-22 (issue 876). In US dollars.
export const plans = {
  perStudentMonth: 2,
  minimumMonth: 150,
  setup: 1000,
} as const;

/** What hosting costs for a year: per student, but never less than the monthly minimum. */
export const yearlyPrice = (students: number) =>
  12 * Math.max(plans.minimumMonth, students * plans.perStudentMonth);

export const dollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;
