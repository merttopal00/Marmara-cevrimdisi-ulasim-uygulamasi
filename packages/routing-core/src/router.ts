import {
  decodePolyline,
  estimateWalkSeconds,
  haversineMeters,
  slicePolylineBetween,
} from './geo';
import { GraphPattern, RoutingGraph, TransitStore } from './store';
import {
  LatLon,
  MODE_META,
  RouteEndpoint,
  RouteLeg,
  RoutingProfile,
  Stop,
  TransitItinerary,
  TransitLeg,
  WalkLeg,
} from './types';

interface ProfileWeights {
  label: string;
  walkMultiplier: number;
  boardingPenaltySec: number;
  transferPenaltySec: number;
  maxTransfers: number;
  preferRailFerry: boolean;
}

const PROFILE_CONFIG: Record<RoutingProfile, ProfileWeights> = {
  balanced: {
    label: 'Önerilen Rota',
    walkMultiplier: 1.35,
    boardingPenaltySec: 180,
    transferPenaltySec: 420,
    maxTransfers: 3,
    preferRailFerry: false,
  },
  rail_ferry: {
    label: 'Raylı / Vapur Ağırlıklı',
    walkMultiplier: 1.25,
    boardingPenaltySec: 150,
    transferPenaltySec: 280,
    maxTransfers: 3,
    preferRailFerry: true,
  },
  min_transfers: {
    label: 'En Az Aktarma',
    walkMultiplier: 1.5,
    boardingPenaltySec: 240,
    transferPenaltySec: 1500,
    maxTransfers: 2,
    preferRailFerry: false,
  },
  least_walking: {
    label: 'En Az Yürüme',
    walkMultiplier: 2.8,
    boardingPenaltySec: 180,
    transferPenaltySec: 450,
    maxTransfers: 3,
    preferRailFerry: false,
  },
};

interface HeapNode {
  stopId: string;
  rides: number;
  lastWasWalk: boolean;
  cost: number;
  fScore: number;
  realSec: number;
  walkM: number;
  prevIdx: number;
  action:
    | { kind: 'start'; fromName: string; fromLatLon: LatLon; walkDistM: number; walkSec: number }
    | { kind: 'walk'; toStopId: string; walkDistM: number; walkSec: number }
    | {
        kind: 'ride';
        patternId: string;
        fromSeq: number;
        toSeq: number;
        distM: number;
        rideSec: number;
      };
}

class MinHeap {
  private items: number[] = [];
  constructor(private readonly nodes: HeapNode[]) {}

  get size(): number {
    return this.items.length;
  }

  push(idx: number): void {
    this.items.push(idx);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.nodes[this.items[parent]].fScore <= this.nodes[this.items[i]].fScore) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }

  pop(): number | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const len = this.items.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < len && this.nodes[this.items[l]].fScore < this.nodes[this.items[smallest]].fScore) {
          smallest = l;
        }
        if (r < len && this.nodes[this.items[r]].fScore < this.nodes[this.items[smallest]].fScore) {
          smallest = r;
        }
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

function resolveCandidateStops(
  graph: RoutingGraph,
  endpoint: RouteEndpoint,
  maxRadiusM = 1200,
  fallbackCount = 4,
): Array<{ stop: Stop; distM: number; walkSec: number; coord: LatLon; label: string }> {
  if (endpoint.kind === 'stop') {
    const stop = graph.stopsById.get(endpoint.stopId);
    if (!stop) return [];
    return [
      {
        stop,
        distM: 0,
        walkSec: 0,
        coord: { lat: stop.lat, lon: stop.lon },
        label: stop.name,
      },
    ];
  }

  const allSorted = graph.stopsList
    .map((stop) => ({
      stop,
      distM: Math.round(haversineMeters(endpoint.lat, endpoint.lon, stop.lat, stop.lon)),
    }))
    .sort((a, b) => a.distM - b.distM);

  const within = allSorted.filter((x) => x.distM <= maxRadiusM).slice(0, 8);
  const chosen = within.length > 0 ? within : allSorted.slice(0, fallbackCount).filter((x) => x.distM <= 3500);

  return chosen.map((c) => ({
    stop: c.stop,
    distM: c.distM,
    walkSec: c.distM > 15 ? estimateWalkSeconds(c.distM) : 0,
    coord: { lat: endpoint.lat, lon: endpoint.lon },
    label: endpoint.label ?? 'Konumunuz',
  }));
}

export class OfflineRouter {
  constructor(private readonly store: TransitStore) {}

  async planRoutes(
    origin: RouteEndpoint,
    destination: RouteEndpoint,
    profiles: RoutingProfile[] = ['balanced', 'rail_ferry', 'min_transfers', 'least_walking'],
  ): Promise<TransitItinerary[]> {
    const graph = await this.store.loadRoutingGraph();
    const originCandidates = resolveCandidateStops(graph, origin);
    const destCandidates = resolveCandidateStops(graph, destination);

    if (originCandidates.length === 0 || destCandidates.length === 0) {
      return [];
    }

    const results: TransitItinerary[] = [];
    const seenSignatures = new Set<string>();

    for (const profile of profiles) {
      const itinerary = this.solveForProfile(graph, originCandidates, destCandidates, profile);
      if (!itinerary) continue;

      const sig = itinerary.legs
        .filter((l): l is TransitLeg => l.type === 'transit')
        .map((l) => `${l.routeId}:${l.fromStop.id}->${l.toStop.id}`)
        .join('|');

      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        results.push(itinerary);
      }
      if (results.length >= 3) break;
    }

    return results.sort((a, b) => a.totalDurationSec - b.totalDurationSec);
  }

  private solveForProfile(
    graph: RoutingGraph,
    originCandidates: ReturnType<typeof resolveCandidateStops>,
    destCandidates: ReturnType<typeof resolveCandidateStops>,
    profile: RoutingProfile,
  ): TransitItinerary | null {
    const cfg = PROFILE_CONFIG[profile];
    const destMap = new Map<string, (typeof destCandidates)[number]>();
    for (const dc of destCandidates) {
      destMap.set(dc.stop.id, dc);
    }
    const goalTarget = destCandidates[0].coord;
    const heuristic = (stopId: string): number => {
      const st = graph.stopsById.get(stopId);
      if (!st) return 0;
      const dist = haversineMeters(st.lat, st.lon, goalTarget.lat, goalTarget.lon);
      // Admissible lower bound: max speed ~16 m/s * min comfort weight 0.65
      return (dist / 16.0) * 0.65;
    };

    const nodes: HeapNode[] = [];
    const heap = new MinHeap(nodes);
    const bestCost = new Map<string, number>();

    const stateKey = (stopId: string, rides: number, lastWasWalk: boolean) =>
      `${stopId}#${rides}#${lastWasWalk ? 1 : 0}`;

    for (const oc of originCandidates) {
      const walkCost = oc.walkSec * cfg.walkMultiplier;
      const idx = nodes.length;
      nodes.push({
        stopId: oc.stop.id,
        rides: 0,
        lastWasWalk: oc.distM > 15,
        cost: walkCost,
        fScore: walkCost + heuristic(oc.stop.id),
        realSec: oc.walkSec,
        walkM: oc.distM,
        prevIdx: -1,
        action: {
          kind: 'start',
          fromName: oc.label,
          fromLatLon: oc.coord,
          walkDistM: oc.distM,
          walkSec: oc.walkSec,
        },
      });
      bestCost.set(stateKey(oc.stop.id, 0, oc.distM > 15), walkCost);
      heap.push(idx);
    }

    let bestGoalIdx = -1;
    let bestGoalTotalCost = Infinity;
    let bestGoalDest: (typeof destCandidates)[number] | null = null;

    // Track lowest cost we've expanded a (patternId, seq) at to avoid redundant pattern scans
    const bestPatternBoard = new Map<string, number>();

    while (heap.size > 0) {
      const curIdx = heap.pop()!;
      const cur = nodes[curIdx];

      if (cur.fScore >= bestGoalTotalCost) {
        break;
      }

      const sk = stateKey(cur.stopId, cur.rides, cur.lastWasWalk);
      if (cur.cost > (bestCost.get(sk) ?? Infinity)) {
        continue;
      }

      // Check if this stop is a destination candidate (require >=1 ride unless origin==dest stop)
      const destMatch = destMap.get(cur.stopId);
      if (destMatch && cur.rides >= 1) {
        const totalCost = cur.cost + destMatch.walkSec * cfg.walkMultiplier;
        if (totalCost < bestGoalTotalCost) {
          bestGoalTotalCost = totalCost;
          bestGoalIdx = curIdx;
          bestGoalDest = destMatch;
        }
      }

      // 1. Expand walking transfers from current stop (only if we didn't just walk)
      if (!cur.lastWasWalk && cur.rides > 0 && cur.rides <= cfg.maxTransfers) {
        const transfers = graph.transfersByStop.get(cur.stopId) ?? [];
        for (const tr of transfers) {
          const nextCost = cur.cost + tr.walkSec * cfg.walkMultiplier;
          const nextF = nextCost + heuristic(tr.toStopId);
          if (nextF >= bestGoalTotalCost) continue;
          const nsk = stateKey(tr.toStopId, cur.rides, true);
          if (nextCost < (bestCost.get(nsk) ?? Infinity)) {
            bestCost.set(nsk, nextCost);
            const nextIdx = nodes.length;
            nodes.push({
              stopId: tr.toStopId,
              rides: cur.rides,
              lastWasWalk: true,
              cost: nextCost,
              fScore: nextF,
              realSec: cur.realSec + tr.walkSec,
              walkM: cur.walkM + tr.distanceM,
              prevIdx: curIdx,
              action: {
                kind: 'walk',
                toStopId: tr.toStopId,
                walkDistM: tr.distanceM,
                walkSec: tr.walkSec,
              },
            });
            heap.push(nextIdx);
          }
        }
      }

      // 2. Board transit patterns passing through current stop
      if (cur.rides > cfg.maxTransfers) continue;
      const passing = graph.stopPatterns.get(cur.stopId) ?? [];

      for (const { patternId, seq } of passing) {
        const pat = graph.patternsById.get(patternId);
        if (!pat || seq >= pat.stopIds.length - 1) continue;
        const route = graph.routesById.get(pat.routeId);
        if (!route) continue;

        const boardKey = `${patternId}#${seq}`;
        if ((bestPatternBoard.get(boardKey) ?? Infinity) <= cur.cost) {
          continue;
        }
        bestPatternBoard.set(boardKey, cur.cost);

        const meta = MODE_META[route.mode];
        const modeWeight = cfg.preferRailFerry
          ? route.mode === 'bus'
            ? 1.65
            : 0.68
          : meta.comfortWeight;
        const nextRides = cur.rides + 1;
        const transferPenalty = cur.rides > 0 ? cfg.transferPenaltySec : 0;
        const boardCost = cfg.boardingPenaltySec + transferPenalty;

        for (let j = seq + 1; j < pat.stopIds.length; j++) {
          const toStopId = pat.stopIds[j];
          const distM = Math.max(50, pat.cumDistM[j] - pat.cumDistM[seq]);
          const stopsTraveled = j - seq;
          const rideSec = Math.round(distM / meta.speedMps + stopsTraveled * meta.dwellSecPerStop);
          const nextCost = cur.cost + boardCost + rideSec * modeWeight;
          const nextF = nextCost + heuristic(toStopId);

          if (nextF >= bestGoalTotalCost) continue;

          const nsk = stateKey(toStopId, nextRides, false);
          if (nextCost < (bestCost.get(nsk) ?? Infinity)) {
            bestCost.set(nsk, nextCost);
            const nextIdx = nodes.length;
            nodes.push({
              stopId: toStopId,
              rides: nextRides,
              lastWasWalk: false,
              cost: nextCost,
              fScore: nextF,
              realSec: cur.realSec + rideSec + (cur.rides > 0 ? 180 : 120),
              walkM: cur.walkM,
              prevIdx: curIdx,
              action: {
                kind: 'ride',
                patternId,
                fromSeq: seq,
                toSeq: j,
                distM: Math.round(distM),
                rideSec,
              },
            });
            heap.push(nextIdx);
          }
        }
      }
    }

    if (bestGoalIdx < 0 || !bestGoalDest) {
      return null;
    }

    return this.buildItinerary(graph, nodes, bestGoalIdx, bestGoalDest, profile, cfg.label);
  }

  private buildItinerary(
    graph: RoutingGraph,
    nodes: HeapNode[],
    goalIdx: number,
    destMatch: { stop: Stop; distM: number; walkSec: number; coord: LatLon; label: string },
    profile: RoutingProfile,
    profileLabel: string,
  ): TransitItinerary {
    const chain: HeapNode[] = [];
    let cursor = goalIdx;
    while (cursor >= 0) {
      chain.push(nodes[cursor]);
      cursor = nodes[cursor].prevIdx;
    }
    chain.reverse();

    const legs: RouteLeg[] = [];
    let transitCount = 0;

    for (const node of chain) {
      if (node.action.kind === 'start') {
        if (node.action.walkDistM > 15) {
          const stop = graph.stopsById.get(node.stopId)!;
          const leg: WalkLeg = {
            type: 'walk',
            fromName: node.action.fromName,
            toName: stop.name,
            toStopId: stop.id,
            distanceM: node.action.walkDistM,
            durationSec: node.action.walkSec,
            coordinates: [node.action.fromLatLon, { lat: stop.lat, lon: stop.lon }],
          };
          legs.push(leg);
        }
      } else if (node.action.kind === 'walk') {
        const prevStop = graph.stopsById.get(nodes[node.prevIdx].stopId)!;
        const toStop = graph.stopsById.get(node.action.toStopId)!;
        const leg: WalkLeg = {
          type: 'walk',
          fromName: prevStop.name,
          toName: toStop.name,
          fromStopId: prevStop.id,
          toStopId: toStop.id,
          distanceM: node.action.walkDistM,
          durationSec: node.action.walkSec,
          coordinates: [
            { lat: prevStop.lat, lon: prevStop.lon },
            { lat: toStop.lat, lon: toStop.lon },
          ],
        };
        legs.push(leg);
      } else if (node.action.kind === 'ride') {
        transitCount++;
        const pat: GraphPattern = graph.patternsById.get(node.action.patternId)!;
        const route = graph.routesById.get(pat.routeId)!;
        const segmentStops = pat.stopIds
          .slice(node.action.fromSeq, node.action.toSeq + 1)
          .map((sid) => graph.stopsById.get(sid)!);

        const fromStop = segmentStops[0];
        const toStop = segmentStops[segmentStops.length - 1];
        const fallbackCoords = segmentStops.map((s) => ({ lat: s.lat, lon: s.lon }));
        const shapeCoords = pat.shapePolyline ? decodePolyline(pat.shapePolyline) : [];
        const coordinates = slicePolylineBetween(
          shapeCoords,
          fallbackCoords,
          { lat: fromStop.lat, lon: fromStop.lon },
          { lat: toStop.lat, lon: toStop.lon },
        );

        const leg: TransitLeg = {
          type: 'transit',
          routeId: route.id,
          patternId: pat.id,
          shortName: route.shortName,
          longName: route.longName,
          headsign: pat.headsign,
          mode: route.mode,
          color: `#${route.color}`,
          textColor: `#${route.textColor}`,
          fromStop,
          toStop,
          stopCount: segmentStops.length - 1,
          intermediateStops: segmentStops.slice(1, -1),
          distanceM: node.action.distM,
          durationSec: node.action.rideSec,
          coordinates,
        };
        legs.push(leg);
      }
    }

    if (destMatch.distM > 15) {
      const leg: WalkLeg = {
        type: 'walk',
        fromName: destMatch.stop.name,
        toName: destMatch.label,
        fromStopId: destMatch.stop.id,
        distanceM: destMatch.distM,
        durationSec: destMatch.walkSec,
        coordinates: [{ lat: destMatch.stop.lat, lon: destMatch.stop.lon }, destMatch.coord],
      };
      legs.push(leg);
    }

    const totalWalkM = legs
      .filter((l): l is WalkLeg => l.type === 'walk')
      .reduce((acc, l) => acc + l.distanceM, 0);

    const lastNode = chain[chain.length - 1];
    const totalDurationSec = lastNode.realSec + destMatch.walkSec;

    return {
      id: `${profile}-${legs.map((l) => (l.type === 'transit' ? l.routeId : 'w')).join('_')}`,
      profile,
      profileLabel,
      totalDurationSec,
      totalWalkM,
      transfers: Math.max(0, transitCount - 1),
      legs,
    };
  }
}
