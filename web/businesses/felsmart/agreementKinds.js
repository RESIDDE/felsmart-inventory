// Felsmart's two kinds of vehicle agreement, and who signs each. Felsmart's own signature (`staff`) is made in the app;
// everyone else signs on the link or in person.
export const KINDS = {
  sale: {
    key: "sale", title: "Vehicle sale and payment agreement", tab: "Sale and payment", prefix: "AGR", staff: "seller",
    roles: { seller: "Seller", buyer: "Buyer", witness1: "Witness 1", witness2: "Witness 2" },
  },
  transfer: {
    key: "transfer", title: "Transfer of ownership agreement", tab: "Transfer of ownership", prefix: "TOA", staff: "agent",
    roles: { owner: "Owner", buyer: "Buyer", agent: "Felsmart (agent)", witness1: "Witness 1", witness2: "Witness 2" },
  },
};

export const kindOf = (a) => KINDS[a?.kind] || KINDS.sale;
export const rolesOf = (a) => kindOf(a).roles;

/** "Sign as …": the role as said in a sentence. */
export const AS = { seller: "seller", buyer: "buyer", owner: "owner", agent: "Felsmart", witness1: "witness 1", witness2: "witness 2" };

/** Papers that may be handed over with a vehicle (tick the ones that are). */
export const PAPERS = ["Customs papers", "Proof of ownership", "Vehicle licence", "Roadworthiness certificate", "Insurance certificate",
  "Purchase receipt", "Service book", "Spare key"];
/** …and on a transfer, the forms for the change of ownership too. */
export const TRANSFER_PAPERS = [...PAPERS, "Change of ownership form", "Owner's ID copy"];
