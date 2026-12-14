import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mainRouteSpans,
  routeTone,
  signalAspect,
  yardSignals,
  yardTrackTone,
} from "./route-state.ts";
import { projectYardLayout } from "./yard-layouts.ts";
import { simulatedSignalAspect } from "./simulation-aspect.ts";
import type { Signal, TrackSegment, Yard } from "./types";

const signal = (overrides: Partial<Signal> = {}): Signal => ({
  id: "S-TEST",
  yardId: "PAT-BLE",
  label: "1D",
  km: 0,
  direction: "OESTE",
  line: "L1",
  aspect: "AZUL",
  status: "ONLINE",
  segmentId: "T-TEST",
  protects: "T-TEST",
  position: { x: 100, y: 296 },
  anchor: { x: 100, y: 310 },
  lastUpdate: 0,
  lastEvent: "Teste",
  ...overrides,
});
const segment: TrackSegment = {
  id: "T-TEST",
  name: "Referência",
  line: "L1",
  startKm: 0,
  endKm: 1,
  points: [
    { x: 0, y: 320 },
    { x: 400, y: 320 },
  ],
  status: "NORMAL",
  occupancy: null,
  speedLimit: 70,
  lastUpdate: 0,
};
const yard: Yard = {
  id: "PAT-BLE",
  name: "BLEZI",
  km: 152,
  position: { x: 620, y: 320 },
  width: 240,
  height: 245,
  tracksInUse: 2,
  tracksTotal: 3,
  layout: projectYardLayout(2, 620, 320),
};
const bleziSignals = yard.layout!.signals.map((item, index) =>
  signal({
    id: `S-BLE-${index}`,
    label: item.label,
    direction: item.direction,
    position: item.point,
    anchor: item.anchor,
  }),
);

test("ordinary simulated traffic keeps signals and the main route blue", () => {
  const occupied = { ...segment, status: "OCUPADO" as const, occupancy: "3021" };
  const signals = bleziSignals.map((item) => ({
    ...item,
    aspect: simulatedSignalAspect(item, occupied),
  }));
  assert(signals.every((item) => item.aspect === "AZUL"));
  assert(mainRouteSpans(occupied, signals).every((span) => span.tone === "AZUL"));
  assert.equal(yardTrackTone(yard, 0, signals), "AZUL");
  assert.equal(yardTrackTone(yard, 1, signals), "BRANCA");
});

test("simulation still highlights explicit restrictions, failures and disconnections", () => {
  for (const status of ["BLOQUEADO", "MANUTENCAO", "FALHA", "SEM_COMUNICACAO"] as const) {
    assert.equal(simulatedSignalAspect(signal(), { ...segment, status }), "VERMELHO");
  }
  assert.equal(simulatedSignalAspect(signal({ status: "FALHA" }), segment), "VERMELHO");
  assert.equal(simulatedSignalAspect(signal({ status: "OFFLINE" }), segment), "CINZA");
  assert.equal(simulatedSignalAspect(signal(), undefined), "VERMELHO");
});

test("only disconnected equipment is shown as grey; a connected failure is red", () => {
  assert.equal(signalAspect(signal({ status: "OFFLINE", aspect: "AZUL" })), "CINZA");
  assert.equal(signalAspect(signal({ status: "FALHA", aspect: "AZUL" })), "VERMELHO");
  assert.equal(signalAspect(signal({ status: "ONLINE", aspect: "CINZA" })), "VERMELHO");
});

test("blue-to-blue is blue, a red indication withdraws the route, missing communication is grey", () => {
  assert.equal(routeTone([signal(), signal()]), "AZUL");
  assert.equal(routeTone([signal(), signal({ aspect: "VERMELHO" })]), "BRANCA");
  assert.equal(routeTone([signal({ aspect: "VERMELHO" }), signal()]), "BRANCA");
  assert.equal(routeTone([signal(), signal({ status: "OFFLINE" })]), "CINZA");
  assert.equal(routeTone([signal({ aspect: "VERMELHO" }), signal({ status: "OFFLINE" })]), "CINZA");
  assert.equal(routeTone([signal({ status: "OFFLINE" }), signal({ aspect: "VERMELHO" })]), "CINZA");
  assert.equal(routeTone([]), "BRANCA");
});

test("disconnection makes only the associated siding grey, including each second siding", () => {
  for (const index of [1, 2, 3, 4, 6, 7]) {
    const layout = projectYardLayout(index, 0, 320);
    const station = { ...yard, id: `PAT-${index}`, layout };
    const signals = layout.signals.map((item, position) =>
      signal({
        id: `${station.id}-${position}`,
        yardId: station.id,
        label: item.label,
        direction: item.direction,
        position: item.point,
        anchor: item.anchor,
      }),
    );
    for (const label of layout.trackSignalLabels[1]!) {
      const disconnected = signals.map((item) =>
        item.label === label ? { ...item, status: "OFFLINE" as const } : item,
      );
      assert.equal(yardTrackTone(station, 1, disconnected), "CINZA");
      assert.equal(yardTrackTone(station, 0, disconnected), "AZUL");
      for (const aspect of ["AZUL", "VERMELHO"] as const) {
        const reconnected = disconnected.map((item) =>
          item.label === label ? { ...item, status: "ONLINE" as const, aspect } : item,
        );
        assert.equal(yardTrackTone(station, 1, reconnected), "BRANCA");
      }
    }
    const unrelated = signal({
      yardId: "ANOTHER-YARD",
      label: layout.trackSignalLabels[1]![0]!,
      status: "OFFLINE",
    });
    assert.equal(yardTrackTone(station, 1, [...signals, unrelated]), "BRANCA");
  }
});

test("without a yard drawing the preceding main signal remains the approach boundary", () => {
  const signals = [
    signal(),
    signal({
      id: "S-2",
      position: { x: 200, y: 296 },
      anchor: { x: 200, y: 310 },
      aspect: "VERMELHO",
    }),
    signal({ id: "S-3", position: { x: 300, y: 296 }, anchor: { x: 300, y: 310 } }),
    signal({
      id: "S-E",
      direction: "LESTE",
      position: { x: 150, y: 345 },
      anchor: { x: 150, y: 331 },
    }),
  ];
  const spans = mainRouteSpans(segment, signals);
  assert.deepEqual(
    spans.map((span) => span.tone),
    ["AZUL", "BRANCA", "AZUL", "AZUL"],
  );
  assert.deepEqual(
    spans.map((span) => span.points.map((point) => point.x)),
    [
      [0, 100],
      [100, 200],
      [200, 300],
      [300, 400],
    ],
  );
  assert(spans.every((span) => span.points.every((point) => point.y === 320)));
  assert.equal(
    mainRouteSpans({ ...segment, status: "SEM_COMUNICACAO" }, signals)[0]!.tone,
    "CINZA",
  );
  assert(
    mainRouteSpans({ ...segment, status: "MANUTENCAO" }, signals).every(
      (span) => span.tone === "BRANCA",
    ),
  );
});

const corridorYards: Yard[] = Array.from({ length: 10 }, (_, index) => ({
  ...yard,
  id: `PAT-${index}`,
  position: { x: 60 + index * 280, y: 320 },
  layout: projectYardLayout(index, 60 + index * 280, 320),
}));
const corridorSignals = corridorYards.flatMap((station) =>
  station.layout!.signals.map((item, index) =>
    signal({
      id: `${station.id}-${index}`,
      yardId: station.id,
      label: item.label,
      position: item.point,
      anchor: item.anchor,
      direction: item.direction,
      route: item.route!,
    }),
  ),
);
const corridor = {
  ...segment,
  points: [
    { x: 45, y: 320 },
    { x: 2855, y: 320 },
  ],
};
const toneAt = (spans: ReturnType<typeof mainRouteSpans>, x: number) =>
  spans.find((span) => x >= span.points[0]!.x && x < span.points.at(-1)!.x)?.tone;

test("BLEZI red 1D stops at the siding entry before reaching 2E, leaving the previous yard blue", () => {
  const station = corridorYards[2]!;
  const main = corridorSignals.find((item) => item.yardId === station.id && item.label === "1D")!;
  const secondEntry = corridorSignals.find(
    (item) => item.yardId === station.id && item.label === "2E",
  )!;
  const changed = corridorSignals.map((item) =>
    item.id === main.id ? { ...item, aspect: "VERMELHO" as const } : item,
  );
  const spans = mainRouteSpans(corridor, changed, corridorYards);
  const white = spans.filter((span) => span.tone === "BRANCA");
  assert.equal(white[0]!.points[0]!.x, 672);
  assert.equal(white.at(-1)!.points.at(-1)!.x, 861);
  assert(secondEntry.anchor!.x < white[0]!.points[0]!.x);
  assert.equal(toneAt(spans, 581), "AZUL");
  assert.equal(toneAt(spans, secondEntry.anchor!.x), "AZUL");
  assert.equal(toneAt(spans, 671), "AZUL");
  assert.equal(toneAt(spans, 673), "BRANCA");
  assert.equal(toneAt(spans, 862), "AZUL");
});

test("each yard uses its own shared siding endpoint without changing geometry or other approaches", () => {
  const geometry = JSON.stringify(corridorYards);
  for (const station of corridorYards) {
    const main = corridorSignals.find((item) => item.yardId === station.id && item.label === "1D")!;
    const entryX = station.layout!.tracks[0]![0]!.x;
    const changed = corridorSignals.map((item) =>
      item.id === main.id ? { ...item, aspect: "VERMELHO" as const } : item,
    );
    const spans = mainRouteSpans(corridor, changed, corridorYards);
    const white = spans.filter((span) => span.tone === "BRANCA");
    assert.equal(white[0]!.points[0]!.x, entryX);
    assert.equal(white.at(-1)!.points.at(-1)!.x, main.anchor!.x);
    assert.equal(toneAt(spans, entryX - 1), "AZUL");
    assert.equal(toneAt(spans, main.anchor!.x + 1), "AZUL");
  }
  assert.equal(JSON.stringify(corridorYards), geometry);
});

test("a yard approach keeps its endpoints across track segments on either side of the row break", () => {
  for (const index of [2, 4, 5]) {
    const station = corridorYards[index]!;
    const main = corridorSignals.find((item) => item.yardId === station.id && item.label === "1D")!;
    const entry = station.layout!.tracks[0]![0]!.x;
    const split = index === 2 ? 740 : index === 4 ? 1300 : 1600;
    const changed = corridorSignals.map((item) =>
      item.id === main.id ? { ...item, aspect: "VERMELHO" as const } : item,
    );
    const sections = [
      [entry - 30, split],
      [split, main.anchor!.x + 30],
    ];
    const white = sections.flatMap(([start, end]) =>
      mainRouteSpans(
        {
          ...segment,
          points: [
            { x: start!, y: 320 },
            { x: end!, y: 320 },
          ],
        },
        changed,
        corridorYards,
      ).filter((span) => span.tone === "BRANCA"),
    );
    assert.deepEqual(
      white.map((span) => span.points.map((point) => point.x)),
      [
        [entry, split],
        [split, main.anchor!.x],
      ],
    );
    assert.equal(toneAt(mainRouteSpans(corridor, changed, corridorYards), 1450), "AZUL");
  }
});

test("offline and adjacent red signals remain confined to their individual yard approaches", () => {
  const changed = corridorSignals.map((item) =>
    item.label === "1D" && item.yardId === "PAT-2"
      ? { ...item, status: "OFFLINE" as const }
      : item.label === "1D" && item.yardId === "PAT-3"
        ? { ...item, aspect: "VERMELHO" as const }
        : item,
  );
  const spans = mainRouteSpans(corridor, changed, corridorYards);
  assert.equal(toneAt(spans, 700), "CINZA");
  assert.equal(toneAt(spans, 870), "AZUL");
  assert.equal(toneAt(spans, 950), "AZUL");
  assert.equal(toneAt(spans, 960), "BRANCA");
  assert.equal(toneAt(spans, 1142), "AZUL");
});

test("a red entry signal does not change the main route", () => {
  const signals = bleziSignals.map((item) =>
    item.label === "1E" ? { ...item, aspect: "VERMELHO" as const } : item,
  );
  assert.equal(yardTrackTone(yard, 0, signals), "BRANCA");
  assert.equal(yardTrackTone(yard, 1, signals), "BRANCA");
  assert.equal(yardTrackTone(yard, 0, bleziSignals), "AZUL");
  const offline = bleziSignals.map((item) =>
    item.label === "2E" ? { ...item, status: "OFFLINE" as const } : item,
  );
  assert.equal(yardTrackTone(yard, 0, offline), "CINZA");
  assert.equal(yardTrackTone(yard, 1, offline), "BRANCA");
  assert(
    mainRouteSpans(
      {
        ...segment,
        points: [
          { x: 620, y: 320 },
          { x: 880, y: 320 },
        ],
      },
      signals,
    ).every((span) => span.tone === "AZUL"),
  );
});

test("BLEZI exposes exactly its 1E, 2E, 3E and 1D", () => {
  const signals = [...bleziSignals, signal({ id: "OTHER", yardId: "PAT-OTHER" })];
  assert.deepEqual(
    yardSignals(yard, signals).map((item) => item.label),
    ["1E", "2E", "3E", "1D"],
  );
});

test("yard tracks retain their original drawing clearances and documented dimensions", () => {
  for (let index = 0; index < 10; index++) {
    const layout = projectYardLayout(index, 60 + index * 280, 320);
    assert.equal(layout.trackSignalLabels.length, layout.tracks.length);
    assert(layout.dimensions.length > 0);
    assert.equal(layout.tracks[0]!.at(-1)!.y, index === 5 ? 313 : 327);
    if (index !== 5) assert.equal(layout.tracks[0]![0]!.y, 327);
    if (layout.tracks[1]) assert.equal(layout.tracks[1][0]!.y - 400, 8);
    assert(layout.switches.every((item) => [313, 327, 408].includes(item.point.y)));
  }
});

test("BLEZI and the other manual spurs use the same left-hand entry as Grebo", () => {
  const reference = projectYardLayout(3, 0, 320).tracks[1];
  for (const index of [2, 4, 6, 7]) {
    const layout = projectYardLayout(index, 0, 320);
    assert.deepEqual(layout.tracks[1], reference);
    const manual = layout.switches.find((item) => item.crossoverType === "MANUAL")!;
    assert.equal(manual.point.x, 115);
    assert.equal(manual.symbolPoint.x, 103);
  }
});

test("Grebo has its own 3E on the second siding, matching Blezi without moving existing signals", () => {
  const grebo = projectYardLayout(3, 0, 320);
  const blezi = projectYardLayout(2, 0, 320);
  const added = grebo.signals.find((item) => item.label === "3E")!;
  const reference = blezi.signals.find((item) => item.label === "3E")!;
  assert.equal(added.technicalId, "S-130");
  assert.equal(added.direction, "LESTE");
  assert.equal(added.route, "DESVIO");
  assert.deepEqual(added.point, reference.point);
  assert.deepEqual(added.anchor, reference.anchor);
  assert.deepEqual(added.labelPoint, reference.labelPoint);
  assert.deepEqual(grebo.trackSignalLabels, [["1E", "2E"], ["3E"]]);
  assert.deepEqual(grebo.tracks[1], blezi.tracks[1]);
  assert.equal(grebo.signals.length, 4);
});

test("Gae Peter Town has horizontal lead-ins on both sides of its double manual crossover", () => {
  const points = projectYardLayout(1, 0, 320).tracks[1]!;
  assert.equal(points.length, 6);
  assert.equal(points[0]!.y, points[1]!.y);
  assert.equal(points.at(-1)!.y, points.at(-2)!.y);
  assert(points[0]!.x < points[1]!.x);
  assert(points.at(-1)!.x > points.at(-2)!.x);
  assert.equal(points[0]!.x, 100);
  assert.equal(points[0]!.y - 400, 8);
});

test("Gae Peter Town replaces lower crossover symbols with 3E and 2D signal locations", () => {
  const layout = projectYardLayout(1, 0, 320);
  const left = layout.signals.find((item) => item.label === "3E")!;
  const right = layout.signals.find((item) => item.label === "2D")!;
  assert.deepEqual(left.point, { x: 103, y: 428 });
  assert.deepEqual(right.point, { x: 170, y: 428 });
  assert.equal(left.direction, "LESTE");
  assert.equal(right.direction, "OESTE");
  assert.equal(left.technicalId, "S-128");
  assert.equal(right.technicalId, "S-129");
  assert.deepEqual(layout.trackSignalLabels[1], ["3E", "2D"]);
  assert.equal(layout.signals.length, 5);
});

test("Gae Peter Town lower siding signals do not withdraw the principal route", () => {
  const layout = projectYardLayout(1, 0, 320);
  const station = { ...yard, id: "PAT-GPT", layout };
  const all = layout.signals.map((item, index) =>
    signal({
      id: `GPT-${index}`,
      yardId: station.id,
      label: item.label,
      direction: item.direction,
      position: item.point,
      anchor: item.anchor,
      route: item.route!,
    }),
  );
  for (const label of ["3E", "2D"]) {
    const restricted = all.map((item) =>
      item.label === label ? { ...item, aspect: "VERMELHO" as const } : item,
    );
    assert(mainRouteSpans(segment, restricted).every((span) => span.tone === "AZUL"));
  }
});
