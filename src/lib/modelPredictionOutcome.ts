import { parseNum } from "@/lib/krx-api";
import type { StockData } from "@/types/krx";

/** 왕복 거래비용: 매도 거래세 0.20% + 수수료(편도 0.0146527%) 두 번. */
export const ROUND_TRIP_COST = 0.002293;

/** 신호일 거래대금이 이 금액(원)보다 적으면 실제로 사고팔기 어려운 종목으로 표시한다. */
export const LOW_LIQUIDITY_VALUE = 1_000_000_000;

export interface DayQuote {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  value: number;
}

export interface OutcomeSummary {
  /** 수익률을 계산할 수 있었던 후보 수 (다음 거래일에 거래된 종목) */
  pickCount: number;
  /** 후보 평균 수익률, 비용 전 */
  pickMean: number | null;
  /** 후보 평균 수익률, 비용 차감 후 */
  pickNetMean: number | null;
  /** 시가보다 종가가 높았던 후보 수 */
  pickUpCount: number;
  /** 같은 날 거래된 전체 종목 수 */
  universeCount: number;
  /** 전체 종목 평균 수익률, 비용 전 */
  universeMean: number | null;
  /** 후보 평균 − 전체 평균 */
  excess: number | null;
}

/** 한국거래소 일별 시세(코스피·코스닥)를 종목코드 기준으로 묶는다. */
export function buildQuoteMap(...lists: Array<StockData[] | undefined>): Map<string, DayQuote> {
  const quotes = new Map<string, DayQuote>();
  for (const list of lists) {
    for (const row of list ?? []) {
      if (!row?.ISU_CD) continue;
      quotes.set(row.ISU_CD, {
        open: parseNum(row.TDD_OPNPRC),
        high: parseNum(row.TDD_HGPRC),
        low: parseNum(row.TDD_LWPRC),
        close: parseNum(row.TDD_CLSPRC),
        volume: parseNum(row.ACC_TRDVOL),
        value: parseNum(row.ACC_TRDVAL),
      });
    }
  }
  return quotes;
}

/** 시가에 사서 그날 종가에 판 수익률. 거래가 없던 날은 null. */
export function openToCloseReturn(quote: DayQuote | undefined): number | null {
  if (!quote || quote.open <= 0 || quote.close <= 0 || quote.volume <= 0) return null;
  return quote.close / quote.open - 1;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 후보 종목과 전체 종목의 '시가→종가' 결과를 요약한다. */
export function summarizeOutcome(
  tickers: string[],
  quotes: Map<string, DayQuote>,
  cost: number = ROUND_TRIP_COST,
): OutcomeSummary {
  const pickReturns = tickers
    .map((ticker) => openToCloseReturn(quotes.get(ticker)))
    .filter((value): value is number => value !== null);
  const universeReturns: number[] = [];
  quotes.forEach((quote) => {
    const value = openToCloseReturn(quote);
    if (value !== null) universeReturns.push(value);
  });

  const pickMean = mean(pickReturns);
  const universeMean = mean(universeReturns);
  return {
    pickCount: pickReturns.length,
    pickMean,
    pickNetMean: pickMean === null ? null : pickMean - cost,
    pickUpCount: pickReturns.filter((value) => value > 0).length,
    universeCount: universeReturns.length,
    universeMean,
    excess: pickMean === null || universeMean === null ? null : pickMean - universeMean,
  };
}
