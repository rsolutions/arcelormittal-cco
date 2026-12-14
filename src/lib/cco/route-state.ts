import type { Point, Signal, TrackSegment, Yard } from "./types";

export type RouteTone = "AZUL" | "BRANCA" | "CINZA";

export interface RouteSpan {
  points: Point[];
  tone: RouteTone;
}

/** Equipment disconnection is the only reason for a grey signal. */
export function signalAspect(signal: Signal): Signal["aspect"] {
  if (signal.status === "OFFLINE") return "CINZA";
  if (signal.status === "FALHA") return "VERMELHO";
  return signal.aspect === "CINZA" ? "VERMELHO" : signal.aspect;
}

/** Missing communication takes precedence over every connected indication. */
export function routeTone(signals: readonly Signal[]): RouteTone {
  if (!signals.length) return "BRANCA";
  const aspects = signals.map(signalAspect);
  if (aspects.includes("CINZA")) return "CINZA";
  if (aspects.includes("VERMELHO")) return "BRANCA";
  return "AZUL";
}

export function yardSignals(yard: Yard, signals: readonly Signal[]): Signal[] {
  return signals
    .filter((signal) => signal.yardId === yard.id)
    .sort((a, b) => {
      if (a.direction !== b.direction) return a.direction === "LESTE" ? -1 : 1;
      return (a.label ?? a.id).localeCompare(b.label ?? b.id, "pt-BR", { numeric: true });
    });
}

/** The second siding is white while connected; disconnection always makes it grey. */
export function yardTrackTone(
  yard: Yard,
  trackIndex: number,
  signals: readonly Signal[],
): RouteTone {
  const labels = yard.layout?.trackSignalLabels[trackIndex] ?? [];
  const tone = routeTone(
    yardSignals(yard, signals).filter((signal) => labels.includes(signal.label ?? "")),
  );
  return trackIndex === 1 && tone !== "CINZA" ? "BRANCA" : tone;
}

/** A right-side signal governs only its yard approach, up to the siding entry on its left. */
export function mainRouteSpans(
  segment: TrackSegment,
  signals: readonly Signal[],
  yards: readonly Yard[] = [],
): RouteSpan[] {
  const start = segment.points[0];
  const end = segment.points.at(-1);
  if (!start || !end) return [];
  const mainSignals = signals
    .filter(
      (signal) =>
        signal.line === segment.line && signal.direction === "OESTE" && signal.route !== "DESVIO",
    )
    .sort((a, b) => (a.anchor?.x ?? a.position.x) - (b.anchor?.x ?? b.position.x));
  const approaches = mainSignals.map((signal, index) => {
    const endX = signal.anchor?.x ?? signal.position.x;
    const previous = mainSignals[index - 1];
    const previousX = previous ? (previous.anchor?.x ?? previous.position.x) : -Infinity;
    // Use the shared drawing endpoint, including its lead-in and clearance.
    // Never extend a red/unknown yard indication back into the previous yard.
    const entryX = yards.find((yard) => yard.id === signal.yardId)?.layout?.tracks[0]?.[0]?.x;
    return {
      signal,
      startX: entryX !== undefined && entryX < endX ? Math.max(entryX, previousX) : previousX,
      endX,
    };
  });
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const boundaries = [
    ...new Set([
      minX,
      ...approaches
        .flatMap((approach) => [approach.startX, approach.endX])
        .filter((x) => x > minX && x < maxX),
      maxX,
    ]),
  ].sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((x, index) => {
    const nextX = boundaries[index + 1]!;
    const middle = (x + nextX) / 2;
    const approach = approaches.find((item) => middle >= item.startX && middle < item.endX);
    // The signal does not color the line beyond either end of its approach.
    let tone: RouteTone = approach
      ? routeTone([approach.signal])
      : mainSignals.length
        ? "AZUL"
        : "BRANCA";
    if (["BLOQUEADO", "MANUTENCAO", "FALHA"].includes(segment.status)) tone = "BRANCA";
    if (segment.status === "SEM_COMUNICACAO") tone = "CINZA";
    const at = (px: number): Point => ({
      x: px,
      y: start.y + (end.y - start.y) * (end.x === start.x ? 0 : (px - start.x) / (end.x - start.x)),
    });
    return { points: [at(x), at(nextX)], tone };
  });
}
