import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BrainCircuit, CalendarDays, ChevronDown, Clock3, Database, Info, Scale } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useStockData } from "@/hooks/useKrxData";
import {
  LOW_LIQUIDITY_VALUE,
  ROUND_TRIP_COST,
  buildQuoteMap,
  openToCloseReturn,
  summarizeOutcome,
  type DayQuote,
  type OutcomeSummary,
} from "@/lib/modelPredictionOutcome";

type PredictionRun = Tables<"model_prediction_runs">;
type PredictionCandidate = Tables<"model_prediction_candidates">;
type PredictionForwardPrice = Tables<"model_prediction_forward_prices">;

async function fetchPredictionRuns() {
  const { data, error } = await supabase
    .from("model_prediction_runs")
    .select("*")
    .order("trade_date", { ascending: false })
    .limit(260);
  if (error) throw error;
  return data ?? [];
}

async function fetchPredictionCandidates(tradeDate: string) {
  const { data, error } = await supabase
    .from("model_prediction_candidates")
    .select("*")
    .eq("trade_date", tradeDate)
    .order("rank_no", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

async function fetchPredictionForwardPrices(tradeDate: string) {
  const { data, error } = await supabase
    .from("model_prediction_forward_prices")
    .select("*")
    .eq("signal_date", tradeDate)
    .order("horizon_day", { ascending: true })
    .order("ticker", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const normalized = value.replace(/-/g, "");
  if (!/^\d{8}$/.test(normalized)) return value;
  return `${normalized.slice(0, 4)}.${normalized.slice(4, 6)}.${normalized.slice(6, 8)}`;
}

function dateFromIso(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isoFromDate(value: Date | undefined) {
  if (!value) return null;
  const year = String(value.getFullYear());
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatGeneratedAt(value: string | null | undefined) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
}

function formatPercent(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "-";
  const percentage = Number(value) * 100;
  const sign = percentage > 0 ? "+" : "";
  return `${sign}${percentage.toFixed(digits)}%`;
}

function formatTradeValue(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "-";
  if (value >= 1_0000_0000_0000) return `${(value / 1_0000_0000_0000).toFixed(1)}조원`;
  if (value >= 100_0000_0000) return `${Math.round(value / 1_0000_0000).toLocaleString("ko-KR")}억원`;
  if (value >= 1_0000_0000) return `${(value / 1_0000_0000).toFixed(1)}억원`;
  if (value >= 1_0000) return `${Math.round(value / 1_0000).toLocaleString("ko-KR")}만원`;
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

function compactYmd(value: string | null | undefined) {
  if (!value) return undefined;
  const normalized = value.replace(/-/g, "");
  return /^\d{8}$/.test(normalized) ? normalized : undefined;
}

function formatPrice(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "-";
  return `${Math.round(Number(value)).toLocaleString("ko-KR")}원`;
}

function percentTone(value: number | null | undefined) {
  if (value === null || value === undefined) return "text-muted-foreground";
  return Number(value) > 0 ? "text-up" : Number(value) < 0 ? "text-down" : "text-foreground";
}

function confidenceLabel(value: string) {
  const labels: Record<string, string> = {
    "short+theme+consensus": "모델·테마 합의",
    "short+theme": "단기·테마 합의",
    "short+consensus": "모델 합의",
    short_only: "단기 모델",
  };
  return labels[value] || value || "-";
}

function isMissingTableError(error: unknown) {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error || "");
  return /model_prediction_runs|model_prediction_candidates|model_prediction_forward_prices|does not exist|schema cache/i.test(message);
}

export function ModelPredictions() {
  const [selectedDate, setSelectedDate] = useState("");
  const runsQuery = useQuery({ queryKey: ["model-prediction-runs"], queryFn: fetchPredictionRuns });
  const runs = (runsQuery.data ?? []) as PredictionRun[];

  useEffect(() => {
    if (!selectedDate && runs.length > 0) setSelectedDate(runs[0].trade_date);
    if (selectedDate && runs.length > 0 && !runs.some((run) => run.trade_date === selectedDate)) {
      setSelectedDate(runs[0].trade_date);
    }
  }, [runs, selectedDate]);

  const candidatesQuery = useQuery({
    queryKey: ["model-prediction-candidates", selectedDate],
    queryFn: () => fetchPredictionCandidates(selectedDate),
    enabled: Boolean(selectedDate),
  });
  const candidates = (candidatesQuery.data ?? []) as PredictionCandidate[];
  const forwardPricesQuery = useQuery({
    queryKey: ["model-prediction-forward-prices", selectedDate],
    queryFn: () => fetchPredictionForwardPrices(selectedDate),
    enabled: Boolean(selectedDate),
  });
  const forwardPrices = (forwardPricesQuery.data ?? []) as PredictionForwardPrice[];
  const forwardPriceMap = useMemo(
    () => new Map(forwardPrices.map((row) => [`${row.ticker}:${row.horizon_day}`, row])),
    [forwardPrices],
  );
  const selectedRun = useMemo(() => runs.find((run) => run.trade_date === selectedDate), [runs, selectedDate]);

  // 실제 결과: 한국거래소 공식 일별 시세로 계산한다 (신호일 거래대금, 다음 거래일 시가·종가).
  const signalYmd = compactYmd(selectedDate);
  const nextTradeDate = useMemo(
    () => forwardPrices.find((row) => row.horizon_day === 1 && row.trade_date)?.trade_date,
    [forwardPrices],
  );
  const nextYmd = compactYmd(nextTradeDate);
  const signalKospiQuery = useStockData("stk", signalYmd);
  const signalKosdaqQuery = useStockData("ksq", signalYmd);
  const nextKospiQuery = useStockData("stk", nextYmd);
  const nextKosdaqQuery = useStockData("ksq", nextYmd);
  const signalQuotes = useMemo(
    () => buildQuoteMap(signalKospiQuery.data, signalKosdaqQuery.data),
    [signalKospiQuery.data, signalKosdaqQuery.data],
  );
  const nextQuotes = useMemo(
    () => buildQuoteMap(nextKospiQuery.data, nextKosdaqQuery.data),
    [nextKospiQuery.data, nextKosdaqQuery.data],
  );
  const outcome = useMemo(
    () => summarizeOutcome(candidates.map((candidate) => candidate.ticker), nextQuotes),
    [candidates, nextQuotes],
  );
  const signalQuotesLoading = Boolean(signalYmd) && (signalKospiQuery.isLoading || signalKosdaqQuery.isLoading);
  const nextQuotesLoading = Boolean(nextYmd) && (nextKospiQuery.isLoading || nextKosdaqQuery.isLoading);
  const isLoading =
    runsQuery.isLoading ||
    (Boolean(selectedDate) && (candidatesQuery.isLoading || forwardPricesQuery.isLoading));
  const error = runsQuery.error || candidatesQuery.error || forwardPricesQuery.error;

  if (error) {
    return (
      <Card className="border-amber-200 bg-amber-50/70">
        <CardContent className="flex gap-3 p-5 text-sm text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">모델 예측 데이터를 불러오지 못했습니다.</p>
            <p className="mt-1 text-xs">
              {isMissingTableError(error)
                ? "Supabase에 모델 예측 테이블을 먼저 생성한 뒤 최신 결과를 동기화해 주세요."
                : "잠시 후 다시 시도해 주세요."}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">다음 거래일 상승 후보</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          장 마감 데이터로 계산한 모델 상위 후보입니다. 예측값은 가능성을 나타내며 수익을 보장하지 않습니다.
        </p>
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-24" />)}
        </div>
      ) : runs.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">아직 적재된 모델 예측 결과가 없습니다.</CardContent></Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <DateSummaryCard
              runs={runs}
              selectedDate={selectedRun?.trade_date ?? selectedDate}
              onDateChange={setSelectedDate}
            />
            <SummaryCard icon={Clock3} label="생성 일시" value={formatGeneratedAt(selectedRun?.generated_at)} />
            <SummaryCard icon={BrainCircuit} label="상승 후보" value={`${selectedRun?.candidate_count ?? candidates.length}개`} />
            <SummaryCard icon={Database} label="모델 학습 기준일" value={formatDate(selectedRun?.model_train_through)} />
          </div>

          <OutcomeCard nextTradeDate={nextTradeDate} loading={nextQuotesLoading} outcome={outcome} />

          <Card className="overflow-hidden">
            <CardHeader className="border-b px-4 py-3">
              <CardTitle className="text-sm">예측 순위</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table className="min-w-[1840px]">
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead className="w-14 text-center">순위</TableHead>
                      <TableHead className="min-w-40">종목</TableHead>
                      <TableHead className="min-w-44">주요 테마</TableHead>
                      <TableHead className="min-w-28 text-right">
                        <span className="block">신호일</span>
                        <span className="block text-[10px] font-normal text-muted-foreground">거래대금</span>
                      </TableHead>
                      <TableHead className="min-w-36 text-right">
                        <span className="block">다음 거래일</span>
                        <span className="block text-[10px] font-normal text-muted-foreground">시가→종가</span>
                      </TableHead>
                      <ForwardHighHead horizon={1} />
                      <ForwardHighHead horizon={2} />
                      <ForwardHighHead horizon={3} />
                      <TableHead className="text-right">상승 확률</TableHead>
                      <TableHead className="text-right">+5% 이상 확률</TableHead>
                      <TableHead className="text-right">예상 종가 수익률</TableHead>
                      <TableHead className="text-right">예상 최고 상승률</TableHead>
                      <TableHead className="text-right">예상 최대 하락률</TableHead>
                      <TableHead className="min-w-32">모델 합의</TableHead>
                      <TableHead className="text-center">기존 스크리닝</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {candidates.map((candidate) => (
                      <TableRow key={`${candidate.trade_date}-${candidate.ticker}`}>
                        <TableCell className="text-center font-semibold">{candidate.rank_no}</TableCell>
                        <TableCell>
                          <p className="font-semibold text-foreground">{candidate.stock_name || "-"}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{candidate.ticker} · {candidate.market}</p>
                        </TableCell>
                        <TableCell className="max-w-56">
                          <p className="truncate" title={candidate.all_theme_names || candidate.primary_theme_name}>
                            {candidate.primary_theme_name || "미분류"}
                          </p>
                        </TableCell>
                        <LiquidityCell
                          quote={signalQuotes.get(candidate.ticker)}
                          loading={signalQuotesLoading}
                          available={signalQuotes.size > 0}
                        />
                        <OpenCloseCell
                          quote={nextQuotes.get(candidate.ticker)}
                          loading={nextQuotesLoading}
                          available={Boolean(nextYmd) && nextQuotes.size > 0}
                        />
                        <ForwardHighCell row={forwardPriceMap.get(`${candidate.ticker}:1`)} />
                        <ForwardHighCell row={forwardPriceMap.get(`${candidate.ticker}:2`)} />
                        <ForwardHighCell row={forwardPriceMap.get(`${candidate.ticker}:3`)} />
                        <TableCell className="text-right tabular-nums">{formatPercent(candidate.p_up_1d)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPercent(candidate.p_max_up_ge_5pct_1d)}</TableCell>
                        <TableCell className={`text-right font-medium tabular-nums ${percentTone(candidate.pred_return_1d)}`}>
                          {formatPercent(candidate.pred_return_1d)}
                        </TableCell>
                        <TableCell className={`text-right font-medium tabular-nums ${percentTone(candidate.pred_max_upside_1d)}`}>
                          {formatPercent(candidate.pred_max_upside_1d)}
                        </TableCell>
                        <TableCell className={`text-right font-medium tabular-nums ${percentTone(candidate.pred_max_downside_1d)}`}>
                          {formatPercent(candidate.pred_max_downside_1d)}
                        </TableCell>
                        <TableCell><Badge variant="secondary">{confidenceLabel(candidate.confidence)}</Badge></TableCell>
                        <TableCell className="text-center">
                          {candidate.in_screening ? <Badge>포함</Badge> : <span className="text-muted-foreground">-</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                    {candidates.length === 0 ? (
                      <TableRow><TableCell colSpan={15} className="h-32 text-center text-muted-foreground">후보 데이터가 없습니다.</TableCell></TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function DateSummaryCard({
  runs,
  selectedDate,
  onDateChange,
}: {
  runs: PredictionRun[];
  selectedDate: string;
  onDateChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const availableDates = useMemo(() => new Set(runs.map((run) => run.trade_date)), [runs]);
  const selected = dateFromIso(selectedDate);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Card className="border-slate-200 bg-white/95 shadow-sm">
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-slate-50"
            aria-label={`기준일 ${formatDate(selectedDate)}. 달력에서 날짜 선택`}
          >
            <div className="rounded-lg bg-slate-100 p-2 text-slate-600">
              <CalendarDays className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-muted-foreground">기준일</p>
              <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
                {formatDate(selectedDate)}
              </p>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
      </Card>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? dateFromIso(runs[0]?.trade_date) ?? new Date()}
          onSelect={(date) => {
            const isoDate = isoFromDate(date);
            if (isoDate && availableDates.has(isoDate)) {
              onDateChange(isoDate);
              setOpen(false);
            }
          }}
          disabled={(date) => !availableDates.has(isoFromDate(date) ?? "")}
          initialFocus
          className="pointer-events-auto p-3"
        />
      </PopoverContent>
    </Popover>
  );
}

function ForwardHighHead({ horizon }: { horizon: number }) {
  return (
    <TableHead className="min-w-32 text-right">
      <span className="block">+{horizon}영업일</span>
      <span className="block text-[10px] font-normal text-muted-foreground">고가(신호일 종가 대비)</span>
    </TableHead>
  );
}

function ForwardHighCell({ row }: { row: PredictionForwardPrice | undefined }) {
  if (!row || row.high_price === null || row.high_return === null) {
    return <TableCell className="text-right text-xs text-muted-foreground">데이터 미확보</TableCell>;
  }

  return (
    <TableCell className="text-right tabular-nums">
      <p className="font-medium text-foreground">{formatPrice(row.high_price)}</p>
      <p className={`mt-0.5 text-xs font-semibold ${percentTone(row.high_return)}`}>
        {formatPercent(row.high_return)}
      </p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(row.trade_date)}</p>
    </TableCell>
  );
}

function OutcomeCard({
  nextTradeDate,
  loading,
  outcome,
}: {
  nextTradeDate: string | undefined;
  loading: boolean;
  outcome: OutcomeSummary;
}) {
  const hasQuotes = outcome.universeCount > 0;

  return (
    <Card className="border-slate-200 bg-white/95 shadow-sm">
      <CardHeader className="border-b px-4 py-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
          <Scale className="h-4 w-4 text-slate-600" />
          다음 거래일 실제 결과
          {nextTradeDate ? <Badge variant="secondary">{formatDate(nextTradeDate)}</Badge> : null}
        </CardTitle>
        <p className="mt-1 text-xs font-normal text-muted-foreground">
          다음 거래일 시가에 사서 그날 종가에 판 경우입니다. 한국거래소 공식 시세로 계산하며, 비용은 매도
          거래세와 수수료를 합친 왕복 {(ROUND_TRIP_COST * 100).toFixed(2)}%입니다.
        </p>
      </CardHeader>
      <CardContent className="p-4">
        {!nextTradeDate ? (
          <p className="text-sm text-muted-foreground">다음 거래일이 지나면 표시됩니다.</p>
        ) : loading ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-14" />)}
          </div>
        ) : !hasQuotes ? (
          <p className="text-sm text-muted-foreground">
            한국거래소 시세가 아직 올라오지 않았습니다. 보통 다음 날 아침에 반영됩니다.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <OutcomeStat
              label="후보 평균"
              value={outcome.pickMean}
              note={`오른 종목 ${outcome.pickUpCount}/${outcome.pickCount}`}
            />
            <OutcomeStat label="비용 차감 후" value={outcome.pickNetMean} note="거래세·수수료 포함" />
            <OutcomeStat
              label="전체 종목 평균"
              value={outcome.universeMean}
              note={`코스피·코스닥 ${outcome.universeCount.toLocaleString("ko-KR")}종목`}
            />
            <OutcomeStat label="전체 대비" value={outcome.excess} note="후보 평균 − 전체 평균" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function OutcomeStat({ label, value, note }: { label: string; value: number | null; note: string }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold tabular-nums ${percentTone(value)}`}>{formatPercent(value, 2)}</p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{note}</p>
    </div>
  );
}

function LiquidityCell({
  quote,
  loading,
  available,
}: {
  quote: DayQuote | undefined;
  loading: boolean;
  available: boolean;
}) {
  if (loading) return <TableCell className="text-right text-xs text-muted-foreground">불러오는 중</TableCell>;
  if (!available) return <TableCell className="text-right text-xs text-muted-foreground">집계 전</TableCell>;
  if (!quote) return <TableCell className="text-right text-xs text-muted-foreground">-</TableCell>;

  const isThin = quote.value < LOW_LIQUIDITY_VALUE;
  return (
    <TableCell className="text-right tabular-nums">
      <p className="font-medium text-foreground">{formatTradeValue(quote.value)}</p>
      {isThin ? (
        <p className="mt-0.5 text-[10px] font-semibold text-amber-600" title="신호일 거래대금 10억 원 미만">
          거래 적음
        </p>
      ) : null}
    </TableCell>
  );
}

function OpenCloseCell({
  quote,
  loading,
  available,
}: {
  quote: DayQuote | undefined;
  loading: boolean;
  available: boolean;
}) {
  if (loading) return <TableCell className="text-right text-xs text-muted-foreground">불러오는 중</TableCell>;
  if (!available) return <TableCell className="text-right text-xs text-muted-foreground">집계 전</TableCell>;

  const realized = openToCloseReturn(quote);
  if (!quote || realized === null) {
    return <TableCell className="text-right text-xs text-muted-foreground">거래 없음</TableCell>;
  }

  return (
    <TableCell className="text-right tabular-nums">
      <p className={`font-semibold ${percentTone(realized)}`}>{formatPercent(realized, 2)}</p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">
        {formatPrice(quote.open)} → {formatPrice(quote.close)}
      </p>
    </TableCell>
  );
}

function SummaryCard({ icon: Icon, label, value }: { icon: typeof CalendarDays; label: string; value: string }) {
  return (
    <Card className="border-slate-200 bg-white/95 shadow-sm">
      <CardContent className="flex items-center gap-3 p-4">
        <div className="rounded-lg bg-slate-100 p-2 text-slate-600"><Icon className="h-4 w-4" /></div>
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground" title={value}>{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
