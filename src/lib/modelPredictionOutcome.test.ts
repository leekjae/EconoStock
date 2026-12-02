import { describe, expect, it } from "vitest";

import type { StockData } from "@/types/krx";
import {
  ROUND_TRIP_COST,
  buildQuoteMap,
  openToCloseReturn,
  summarizeOutcome,
} from "./modelPredictionOutcome";

function row(code: string, open: string, close: string, volume = "1,000", value = "1,000,000"): StockData {
  return {
    BAS_DD: "20261130",
    ISU_CD: code,
    ISU_NM: code,
    MKT_NM: "KOSPI",
    SECT_TP_NM: "",
    TDD_CLSPRC: close,
    CMPPREVDD_PRC: "0",
    FLUC_RT: "0",
    TDD_OPNPRC: open,
    TDD_HGPRC: close,
    TDD_LWPRC: open,
    ACC_TRDVOL: volume,
    ACC_TRDVAL: value,
    MKTCAP: "0",
    LIST_SHRS: "0",
  };
}

describe("modelPredictionOutcome", () => {
  it("parses exchange rows with thousands separators and merges markets", () => {
    const quotes = buildQuoteMap([row("000001", "10,000", "10,500")], undefined, [row("000002", "2,000", "1,900")]);
    expect(quotes.size).toBe(2);
    expect(quotes.get("000001")).toMatchObject({ open: 10000, close: 10500, volume: 1000, value: 1000000 });
  });

  it("returns null when the stock did not trade", () => {
    const quotes = buildQuoteMap([row("000001", "0", "5,000", "0", "0"), row("000002", "5,000", "5,000", "0", "0")]);
    expect(openToCloseReturn(quotes.get("000001"))).toBeNull();
    expect(openToCloseReturn(quotes.get("000002"))).toBeNull();
    expect(openToCloseReturn(undefined)).toBeNull();
  });

  it("summarizes picks against every traded stock", () => {
    const quotes = buildQuoteMap([
      row("000001", "10,000", "10,500"), // +5%
      row("000002", "2,000", "1,900"), // -5%
      row("000003", "1,000", "1,030"), // +3%
      row("000004", "0", "700", "0", "0"), // 거래 없음
    ]);
    const summary = summarizeOutcome(["000001", "000003", "000004", "999999"], quotes);
    expect(summary.pickCount).toBe(2);
    expect(summary.pickUpCount).toBe(2);
    expect(summary.pickMean).toBeCloseTo(0.04, 10);
    expect(summary.pickNetMean).toBeCloseTo(0.04 - ROUND_TRIP_COST, 10);
    expect(summary.universeCount).toBe(3);
    expect(summary.universeMean).toBeCloseTo(0.01, 10);
    expect(summary.excess).toBeCloseTo(0.03, 10);
  });

  it("reports nothing when prices are not available yet", () => {
    const summary = summarizeOutcome(["000001"], buildQuoteMap(undefined, undefined));
    expect(summary).toMatchObject({ pickCount: 0, pickMean: null, pickNetMean: null, universeCount: 0, universeMean: null, excess: null });
  });
});
