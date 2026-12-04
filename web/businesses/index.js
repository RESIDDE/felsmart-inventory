// The businesses in the Felsmart group, in the order the switcher shows them.
// To add one: give it a folder here like the others, and a module in server/erp/biz/.
import agro from "./agro/index.js";
import felsmart from "./felsmart/index.js";
import properties from "./properties/index.js";
import sunny from "./sunny/index.js";

export const BUSINESS_LIST = [felsmart, sunny, agro, properties];
export const BUSINESSES = Object.fromEntries(BUSINESS_LIST.map((b) => [b.key, b]));
