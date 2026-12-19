The database contains no important data and can be deleted when debugging.

After any `npm run reset` that touches `schema.ts`, always run `npm run db:migrate`.

Make sure to update the seed script after schema changes are finalized.
