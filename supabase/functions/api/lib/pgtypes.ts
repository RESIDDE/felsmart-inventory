// postgres.js type parsing to match what the app expects: bigint (COUNT, ids) and numeric (SUM, round) as plain
// numbers, dates and timestamps left as text (the schema stores them as text anyway).

const num = (x: string) => Number(x);

export const pgTypes = {
  bigint: { to: 20, from: [20], serialize: (x: any) => String(x), parse: num },
  numeric: { to: 1700, from: [1700], serialize: (x: any) => String(x), parse: num },
};
