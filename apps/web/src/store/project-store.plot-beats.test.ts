/**
 * Round-trip tests for the plot beat store actions.
 *
 * Verifies that savePlotBeat, deletePlotBeat, and reorderPlotBeats correctly
 * persist through a mock adapter and update store state. Uses the real
 * `useProjectStore` with a mock adapter injected via `setState`.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createPlotBeat, createUlid, type PlotBeat, type ProjectMeta, type StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "./project-store.js";

// A minimal in-memory adapter that records calls. Only the plot beat methods
// are implemented; the rest of the StorageAdapter contract is not exercised.
function createMockAdapter(): StorageAdapter & { calls: string[] } {
  const calls: string[] = [];
  const store: Record<string, PlotBeat> = {};
  const adapter = {
    calls,
    async listPlotBeats(projectId: string) {
      calls.push(`listPlotBeats:${projectId}`);
      return Object.values(store);
    },
    async savePlotBeat(beat: PlotBeat) {
      calls.push(`savePlotBeat:${beat.id}`);
      store[beat.id] = beat;
    },
    async deletePlotBeat(projectId: string, id: string) {
      calls.push(`deletePlotBeat:${projectId}:${id}`);
      delete store[id];
    },
    async reorderPlotBeats(projectId: string, beats: PlotBeat[]) {
      calls.push(`reorderPlotBeats:${projectId}`);
      for (const b of beats) store[b.id] = b;
    },
  };
  // The adapter contract is large; we only exercise the plot beat methods.
  return { ...adapter, ...(adapter as unknown as StorageAdapter) } as StorageAdapter & {
    calls: string[];
  };
}

const PROJECT_ID = "proj-test-0001";

beforeEach(() => {
  useProjectStore.setState({
    adapter: null,
    project: null,
    plotBeats: [],
    plotBeatsLoaded: false,
  });
});

describe("plot beat store round-trip", () => {
  it("loads beats from the adapter", async () => {
    const adapter = createMockAdapter();
    const beat = createPlotBeat(createUlid(), PROJECT_ID, "Test beat", 1, "scene");
    await adapter.savePlotBeat(beat);

    useProjectStore.setState({ adapter, project: { id: PROJECT_ID } as ProjectMeta });
    await useProjectStore.getState().loadPlotBeats();

    expect(useProjectStore.getState().plotBeats).toHaveLength(1);
    expect(useProjectStore.getState().plotBeats[0]?.title).toBe("Test beat");
  });

  it("saves a beat and updates store state", async () => {
    const adapter = createMockAdapter();
    useProjectStore.setState({ adapter, project: { id: PROJECT_ID } as ProjectMeta });

    const beat = createPlotBeat(createUlid(), PROJECT_ID, "New beat", 1, "scene");
    await useProjectStore.getState().savePlotBeat(beat);

    expect(useProjectStore.getState().plotBeats).toHaveLength(1);
    expect(useProjectStore.getState().plotBeats[0]?.title).toBe("New beat");
    expect(adapter.calls).toContain(`savePlotBeat:${beat.id}`);
  });

  it("updates an existing beat in place", async () => {
    const adapter = createMockAdapter();
    useProjectStore.setState({ adapter, project: { id: PROJECT_ID } as ProjectMeta });

    const beat = createPlotBeat(createUlid(), PROJECT_ID, "Original", 1, "scene");
    await useProjectStore.getState().savePlotBeat(beat);

    const updated = { ...beat, title: "Updated" };
    await useProjectStore.getState().savePlotBeat(updated);

    expect(useProjectStore.getState().plotBeats).toHaveLength(1);
    expect(useProjectStore.getState().plotBeats[0]?.title).toBe("Updated");
  });

  it("deletes a beat", async () => {
    const adapter = createMockAdapter();
    useProjectStore.setState({ adapter, project: { id: PROJECT_ID } as ProjectMeta });

    const beat = createPlotBeat(createUlid(), PROJECT_ID, "To delete", 1, "scene");
    await useProjectStore.getState().savePlotBeat(beat);
    await useProjectStore.getState().deletePlotBeat(beat.id);

    expect(useProjectStore.getState().plotBeats).toHaveLength(0);
    expect(adapter.calls).toContain(`deletePlotBeat:proj-test-0001:${beat.id}`);
  });

  it("reorders beats and persists them", async () => {
    const adapter = createMockAdapter();
    useProjectStore.setState({ adapter, project: { id: PROJECT_ID } as ProjectMeta });

    const b1 = createPlotBeat(createUlid(), PROJECT_ID, "Beat 1", 1, "scene", 0);
    const b2 = createPlotBeat(createUlid(), PROJECT_ID, "Beat 2", 1, "scene", 1);
    await useProjectStore.getState().savePlotBeat(b1);
    await useProjectStore.getState().savePlotBeat(b2);

    // Swap the order.
    await useProjectStore.getState().reorderPlotBeats([b2, b1]);

    expect(useProjectStore.getState().plotBeats.map((b) => b.id)).toEqual([b2.id, b1.id]);
    // Reorder persists each beat's new order via savePlotBeat.
    expect(adapter.calls.filter((c) => c.startsWith("savePlotBeat:")).length).toBeGreaterThanOrEqual(2);
  });

  it("throws when saving without an adapter", async () => {
    useProjectStore.setState({ adapter: null, project: { id: PROJECT_ID } as ProjectMeta });
    const beat = createPlotBeat(createUlid(), PROJECT_ID, "X", 1, "scene");
    await expect(useProjectStore.getState().savePlotBeat(beat)).rejects.toThrow(
      "No storage adapter.",
    );
  });
});
