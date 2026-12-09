// Felsunny Technology Ltd (FEL Sunny): electronics and appliances.
import { ARCHIVE, DASHBOARD, EXPENSES, PROFORMAS, SALES, SETTINGS } from "../shared.js";
import { lazy } from "react";

// Its pages load the first time they are opened.
const Products = lazy(() => import("./Products.jsx"));
const Purchases = lazy(() => import("./Purchases.jsx"));
const Customers = lazy(() => import("../../app/pages/Customers.jsx"));

export default {
  key: "sunny",
  name: "Felsunny Technology Ltd",   // as its documents print it
  short: "FEL Sunny",   // under its icon on a phone home screen
  tagline: "Electronics & appliances",
  color: "#4C8DFF",
  stamp: "/brand/sunny-stamp.png",   // the company stamp on its documents (the real stamp, cut out of its paper)
  // the Felsunny letterhead on documents: its name block, and the UK office beside the Nigeria address from
  // Settings → Company details (which also gives the website, email, first phone and RC number)
  letterhead: {
    style: "sunny", brand: "FELSUNNY", sub: "Technology Ltd", phones: ["+44 7308 762070"],
    offices: [{ label: "United Kingdom", lines: ["12 Devon Road", "Wolverhampton WV1 4BE"] }], homeLabel: "Nigeria",
    // printed where a document's company details were left blank
    defaults: { name: "Felsunny Technology Ltd", rc_number: "1076357", website: "www.felsunny.com", email: "felixsundaytech@gmail.com",
      phone: "+234 (0) 8035616805", address: "Plot 556 Katampe Road, Opposite Harmony Court, Jahi, Abuja-FCT" },
  },
  nav: [
    DASHBOARD,
    { to: "products", label: "Products", icon: "box", count: "low_stock", countLabel: "low on stock", neutral: true },
    { to: "customers", label: "Customers", icon: "users" },
    SALES, PROFORMAS,
    { to: "purchases", label: "Purchases", icon: "truck", count: "supplier_due", countLabel: "overdue to suppliers" },
    EXPENSES, ARCHIVE, SETTINGS,
  ],
  pages: { products: Products, customers: Customers, purchases: Purchases },
  item: { one: "product", many: "products", page: "products", param: "product", icon: "box", pick: "Choose a product…",
    gone: "Short of stock", goneLong: "can't be filled from stock right now" },
  link: null,
  walkin: true,
  extras: ["TV wall mounting and setup", "AC installation", "Delivery", "Extended warranty (1 year)", "Installation and demo"],
};
