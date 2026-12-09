// Felsmart: the vehicle dealership.
import { ARCHIVE, DASHBOARD, EXPENSES, PROFORMAS, SALES, SETTINGS } from "../shared.js";
import { lazy } from "react";
import VinScan from "./VinScan.jsx";
import TypedVehicle, { BLANK_TYPED, typedDetails, typedStarted, typedTitle } from "./TypedVehicle.jsx";

// Its pages load the first time they are opened.
const Customers = lazy(() => import("../../app/pages/Customers.jsx"));
const Sources = lazy(() => import("./Sources.jsx"));
const Vehicles = lazy(() => import("./Vehicles.jsx"));
const Agreements = lazy(() => import("./Agreements.jsx"));
const Agreement = lazy(() => import("./Agreement.jsx"));
const Chargers = lazy(() => import("./Chargers.jsx"));
const Repairs = lazy(() => import("./Repairs.jsx"));
const JobCard = lazy(() => import("./JobCard.jsx"));

export default {
  key: "felsmart",
  name: "Felsmart",
  tagline: "Vehicle dealership",
  color: "#F0703F",
  logo: "/brand/felsmart-logo.png",   // printed on documents until a logo is uploaded in Settings
  stamp: "/brand/felsmart-stamp.png",   // the company stamp on its documents (the real stamp, cut out of its paper)
  // the Felsmart letterhead on documents (contact details come from Settings → Company details)
  letterhead: {
    style: "felsmart", tagline: "One Hub. Every Mobility Solution.", city: "Abuja, Nigeria",
    // printed where a document's company details were left blank
    defaults: { name: "Felsmart New Energy Mobility Ltd.", phone: "+234 803 561 6805", email: "support@felsmart.com",
      website: "www.felsmart.com", address: "556 Katampe Rd, Opposite Harmony Court Estate, Kado, Jahi, Abuja 900001, Nigeria" },
  },
  nav: [
    DASHBOARD,
    { to: "vehicles", label: "Vehicles", icon: "car" },
    { to: "chargers", label: "EV chargers", short: "Chargers", icon: "charger" },
    { to: "repairs", label: "Auto repairs", short: "Repairs", icon: "wrench" },
    { to: "sources", label: "Sources", icon: "truck" },
    { to: "customers", label: "Customers", icon: "users" },
    SALES, { to: "agreements", label: "Agreements", short: "Agreements", icon: "edit" }, PROFORMAS, EXPENSES, ARCHIVE, SETTINGS,
  ],
  pages: { vehicles: Vehicles, chargers: Chargers, repairs: Repairs, "repairs/:id/card": JobCard, sources: Sources, customers: Customers, agreements: Agreements, "agreements/:id": Agreement },
  // agreements (Felsmart only): sale and payment, and transfer of ownership
  agreements: true,
  // what a sale line sells, and where to open one
  item: { one: "vehicle", many: "vehicles", page: "vehicles", param: "vehicle", icon: "car", pick: "Choose a vehicle from stock…",
    gone: "Vehicle sold", goneLong: "has been sold to someone else" },
  // what an expense can be tied to
  link: { page: "vehicles", param: "vehicle" },
  requiresItem: true,
  // proformas can also quote vehicles that aren't in stock, typed in (make, model, year, price…)
  typed: { button: "Vehicle not in stock", tag: "Not in stock · typed in", Fields: TypedVehicle, blank: BLANK_TYPED,
    started: typedStarted, title: typedTitle, details: typedDetails, unit: ["vehicle", "vehicles"],
    intro: "For a vehicle you'll order or that's on its way. It prints on the proforma like a vehicle from stock.",
    Scan: VinScan,
    // a sale can type one in too: recording the sale adds it to Vehicles, sold on this sale
    sale: { tag: "Not in stock · added to Vehicles when the sale is recorded", add: "Add to sale",
      intro: "For a vehicle that isn't in Vehicles yet. Recording the sale adds it there, already sold." } },
  extras: ["Vehicle registration and plate number", "Comprehensive insurance (1 year)", "Home charger installation (7 kW wallbox)",
    "Delivery", "Window tinting and floor mats", "Extended warranty"],
};
