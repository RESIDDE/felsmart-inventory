// What every business module provides to the shared code (sales, expenses, dashboard). See biz/*.ts.

import type { Db } from "./db.ts";
import type { Now } from "./util.ts";
import type { Routes } from "./routes.ts";

export interface Line {
  item_id: number | null;
  description: string;
  details: string | null;
  qty: number;
  unit: string | null;
  unit_price: number;
  amount: number;
  spec?: Record<string, any> | null;
  position?: number;
}

export interface Business {
  key: string;
  ITEM: { one: string; many: string; a: string };
  REQUIRES_ITEM: boolean;
  PLANS: boolean;
  LINK: { one: string; many: string; ref: string } | null;
  TABLES: string[];

  lineFor(con: Db, itemId: number, line: any, forSale: boolean, saleId: number | null): Promise<Omit<Line, "item_id" | "amount">>;
  canSell(con: Db, itemId: number, qty: number): Promise<boolean>;
  onSold(con: Db, now: Now, saleId: number, items: Line[], customerName: string, invoiceNo: string): Promise<void>;
  onVoid(con: Db, now: Now, sale: Record<string, any>, items: Line[]): Promise<void>;
  /** A sale is being edited: put its items back in stock, quietly (onSold runs again with the new lines). */
  onRelease(con: Db, now: Now, sale: Record<string, any>, items: Line[]): Promise<void>;
  stockForForms(con: Db): Promise<any[]>;
  linkExists(con: Db, id: number): Promise<boolean>;
  linkOptions(con: Db): Promise<any[]>;
  counts(con: Db, now: Now): Promise<Record<string, number>>;
  dashboard(con: Db, now: Now): Promise<Record<string, any>>;
  routes: Routes;

  typedLine?(line: any, i: number): Omit<Line, "item_id" | "amount">;
  typedOptions?(con: Db): Promise<any>;
  /** A sale line typed in (not in stock): add it to the stock first and return the new item ids, one per unit. */
  stockTyped?(con: Db, now: Now, line: any, i: number): Promise<number[]>;
}
