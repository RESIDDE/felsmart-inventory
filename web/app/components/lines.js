// The lines of business a sale can belong to, for splitting the Sales page and the Archive (Felsmart: vehicles and EV
// chargers; FEL Properties: sales and rent bills), and a search that looks through everything about a record.

/** The choices for the "Everything / Vehicles / EV chargers" switch, from the kinds actually present. */
export function lineOptions(biz, kinds) {
  const name = biz.item.many[0].toUpperCase() + biz.item.many.slice(1);
  const all = [
    ["sale", biz.key === "properties" ? "Property sales" : name, biz.item.icon],
    ["charger", "EV chargers", "charger"],
    ["repair", "Auto repairs", "wrench"],
    ["rent", "Rent bills", "key"],
  ];
  const present = new Set(kinds);
  // Felsmart always shows both, so the split is there before the first charger sale
  if (biz.key === "felsmart") present.add("sale").add("charger").add("repair");
  const opts = all.filter(([k]) => present.has(k)).map(([value, label, icon]) => ({ value, label, icon }));
  return opts.length > 1 ? opts : [];
}

export const LINE_ICON = { sale: null, charger: "charger", repair: "wrench", rent: "key" };

/**
 * Every word typed must appear somewhere in the record. Amounts match with or without commas and the naira sign
 * ("1050000", "1,050,000", "₦1.05m" won't, but "1050" will), so a figure from a bank alert finds its receipt.
 */
export function searcher(query) {
  const words = query.toLowerCase().replace(/[₦,]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return (...fields) => {
    const hay = fields.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== "").join(" \u0001 ").toLowerCase();
    const bare = hay.replace(/[₦,]/g, "");
    return words.every((w) => hay.includes(w) || bare.includes(w));
  };
}
