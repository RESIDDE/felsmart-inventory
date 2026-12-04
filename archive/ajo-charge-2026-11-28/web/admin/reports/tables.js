// The detailed record tables on the Reports page and in exported documents.
// Columns for each detailed table: [key, heading, kind]
export const TABLES = {
  // A charge costs (battery % added) x (price per 1%). Empty cells: free charges have no price, live charges no end yet.
  charges: { label: "Charges", cols: [["date", "Date"], ["time", "Time"], ["bay", "Bay"], ["who", "Driver / customer"], ["crew", "Crew"], ["type", "Type"], ["battery", "Battery"], ["added", "Added"], ["rate", "Per 1%", "money"], ["amount", "Amount", "money"], ["minutes", "Min"]] },
  tabs: { label: "Crew Tab", cols: [["date", "Date"], ["time", "Time"], ["driver", "Driver"], ["crew", "Crew"], ["amount", "Amount", "money"], ["status", "Status"], ["settled", "Settled"]] },
  free_days: { label: "Free Days", cols: [["date", "Given"], ["driver", "Driver"], ["crew", "Crew"], ["source", "From"], ["used", "Charges used"], ["expires", "Expires"], ["status", "Status"]] },
  rewards: { label: "Customer rewards", cols: [["date", "Earned"], ["customer", "Customer"], ["phone", "Phone"], ["expires", "Expires"], ["used", "Used"], ["status", "Status"]] },
  activity: { label: "Activity log", cols: [["date", "Date"], ["time", "Time"], ["who", "By"], ["action", "Area"], ["summary", "What happened"]] },
  prices: { label: "Price history", cols: [["date", "From"], ["for", "For"], ["amount", "Price per 1%", "money"], ["note", "Note"]] },
};
