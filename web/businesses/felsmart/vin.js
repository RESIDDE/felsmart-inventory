// Reading a VIN (chassis number) while it's typed: the maker from its first characters and the model year from the
// tenth. It's a hint to save typing, not a guarantee: some markets don't follow the year code.

const MAKERS = {
  JT: "Toyota", "4T": "Toyota", "5T": "Toyota", "2T1": "Toyota", "2T3": "Toyota", JTM: "Toyota",
  JTH: "Lexus", JTJ: "Lexus", "2T2": "Lexus", "58A": "Lexus",
  "5YJ": "Tesla", "7SA": "Tesla", LRW: "Tesla", XP7: "Tesla",
  KM8: "Hyundai", KMH: "Hyundai", "5NP": "Hyundai", "5NM": "Hyundai",
  KNA: "Kia", KND: "Kia", "5XY": "Kia", "3KP": "Kia",
  "1HG": "Honda", "2HG": "Honda", "5J6": "Honda", "5FN": "Honda", JHM: "Honda",
  WDD: "Mercedes-Benz", W1K: "Mercedes-Benz", W1N: "Mercedes-Benz", "4JG": "Mercedes-Benz", WDC: "Mercedes-Benz",
  WBA: "BMW", WBS: "BMW", "5UX": "BMW", "5YM": "BMW",
  "1FA": "Ford", "1FM": "Ford", "1FT": "Ford", LVS: "Ford",
  "1N4": "Nissan", "1N6": "Nissan", "5N1": "Nissan", JN1: "Nissan", JN8: "Nissan",
  "3VW": "Volkswagen", WVW: "Volkswagen", WVG: "Volkswagen", LSV: "Volkswagen",
  LGX: "BYD", LC0: "BYD", LS5: "Changan", LS4: "Changan", LMG: "GAC", LB3: "Geely", LVV: "Chery",
  VF3: "Peugeot", VF1: "Renault", SAL: "Land Rover", WP0: "Porsche", WP1: "Porsche", JF1: "Subaru", JM1: "Mazda",
  MA3: "Suzuki", "1G1": "Chevrolet", "1GC": "Chevrolet", "3GN": "Chevrolet", WAU: "Audi", WA1: "Audi", YV1: "Volvo",
};
const YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";   // A = 1980 / 2010 … 9 = 2009 / 2039

export const VIN_MAX = 17;

/** What a VIN box keeps of what's typed or pasted: capitals, numbers and dashes, never more than 17. */
export const cleanVin = (raw) => String(raw || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, VIN_MAX);

export function readVin(raw) {
  const vin = String(raw || "").replace(/\s/g, "").toUpperCase();
  if (vin.length < 3) return null;
  const make = MAKERS[vin.slice(0, 3)] || MAKERS[vin.slice(0, 2)] || null;
  let year = null;
  if (vin.length >= 10) {
    const i = YEAR_CODES.indexOf(vin[9]);
    if (i >= 0) {
      const latest = new Date().getFullYear() + 1;
      year = 1980 + i;
      while (year + 30 <= latest) year += 30;
    }
  }
  const problems = [];
  if (/[IOQ]/.test(vin)) problems.push("VINs never use the letters I, O or Q");
  if (vin.length !== 17) problems.push(`most VINs have 17 characters; this has ${vin.length}`);
  return { make, year, problems };
}
