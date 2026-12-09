// FEL Agro: farming and selling produce.
import { ARCHIVE, DASHBOARD, EXPENSES, PROFORMAS, SALES, SETTINGS } from "../shared.js";
import { lazy } from "react";

// Its pages load the first time they are opened.
const Farm = lazy(() => import("./Farm.jsx"));
const Produce = lazy(() => import("./Produce.jsx"));

export default {
  key: "agro",
  name: "FEL Agro",
  tagline: "Farming & produce",
  color: "#3FBF7F",
  mark: { src: "/brand/agro-mark.png" },
  touchIcon: "/brand/agro-touch.png",   // home-screen icon on iPhone / iPad (180×180)   // its logo icon: side bar, header, switcher, browser tab
  logo: "/brand/agro-logo.png",   // printed on documents until a logo is uploaded in Settings
  logoHeight: 52,
  nav: [
    DASHBOARD,
    { to: "farm", label: "Farm", icon: "sprout", count: "due", countLabel: "due for harvest", neutral: true },
    { to: "produce", label: "Produce", icon: "basket" },
    SALES, PROFORMAS, EXPENSES, ARCHIVE, SETTINGS,
  ],
  pages: { farm: Farm, produce: Produce },
  item: { one: "produce", many: "produce", page: "produce", param: "produce", icon: "basket", pick: "Choose produce from store…",
    gone: "Short in store", goneLong: "can't be filled from what's in store right now" },
  link: { page: "farm", param: "batch" },
  extras: ["Delivery", "Loading and transport", "Bagging", "Dressing and packing (per bird)"],
};
