// FEL Properties: land and houses for sale, flats, shops and offices for rent.
import { ARCHIVE, DASHBOARD, EXPENSES, PROFORMAS, SALES, SETTINGS } from "../shared.js";
import { lazy } from "react";

// Its pages load the first time they are opened.
const Properties = lazy(() => import("./Properties.jsx"));
const Rentals = lazy(() => import("./Rentals.jsx"));

export default {
  key: "properties",
  name: "FEL Properties",
  tagline: "Land, houses & rentals",
  color: "#9B7BFF",
  mark: { src: "/brand/properties-mark.png", plate: true },
  touchIcon: "/brand/properties-touch.png",   // home-screen icon on iPhone / iPad (180×180)   // its logo icon: side bar, header, switcher, browser tab
  logo: "/brand/properties-logo.png",   // printed on documents until a logo is uploaded in Settings
  logoHeight: 52,
  nav: [
    DASHBOARD,
    { to: "properties", label: "Properties", icon: "building" },
    SALES,
    { to: "rentals", label: "Rentals", icon: "key", count: "rent_due", countLabel: "rent to bill", neutral: true },
    PROFORMAS, EXPENSES, ARCHIVE, SETTINGS,
  ],
  pages: { properties: Properties, rentals: Rentals },
  item: { one: "property", many: "properties", page: "properties", param: "unit", icon: "building", pick: "Choose a plot or house for sale…",
    gone: "Property sold", goneLong: "has been sold to someone else" },
  link: { page: "properties", param: "unit" },
  requiresItem: true,
  plans: true,
  extras: ["Survey plan and deed of assignment", "Survey and allocation documents", "Development levy", "Legal fees", "Agency fee"],
};
