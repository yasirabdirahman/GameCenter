export const PS5_HOUR = 'PS5 1 hour'
export const PS5_DOUBLES = 'PS5 2v2'
export const rentalEnd = (s) => new Date(s.extra_hours?.at(-1) ?? s.opened_at).getTime() + 3600000
export const activityLabel = (record) =>
  record.activity === PS5_HOUR && record.rental_hours > 1
    ? 'PS5 ' + record.rental_hours + ' hours'
    : record.activity
