import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  CommuteStore,
  CommuteValidationError,
  RECENT_MAX,
  locationToTarget,
} from "../../../src/commands/webserver/commute-store";
import { isCommuteRoute } from "../../../src/commands/webserver/huds-store";

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "commute-")), "data", "commute.json");
const stop = (id: string, name = id) => ({ type: "stop", id, name });

describe("CommuteStore (#110)", () => {
  it("reads an empty store from a missing or broken file", () => {
    const file = tempFile();
    expect(new CommuteStore(file).read()).toEqual({ people: {}, recent: [] });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{nope");
    expect(new CommuteStore(file).read()).toEqual({ people: {}, recent: [] });
  });

  it("sets and removes a person's destination", () => {
    const store = new CommuteStore(tempFile());
    store.setPerson("Helena", stop("900100003", "S+U Alexanderplatz"), true);
    expect(store.read().people.Helena).toEqual({ target: stop("900100003", "S+U Alexanderplatz"), school: true });
    expect(store.personRoutes()).toEqual({ helena: "Helena" });
    store.setPerson("Helena", null, false);
    expect(store.read().people).toEqual({});
  });

  it("rejects targets the journey search cannot use", () => {
    const store = new CommuteStore(tempFile());
    expect(() => store.setPerson("Jan", { type: "stop", name: "ohne id" }, false)).toThrow(CommuteValidationError);
    expect(() => store.setOnDemand({ type: "address", name: "ohne Koordinaten" })).toThrow(CommuteValidationError);
  });

  it("keeps the on-demand destination and the last five, newest first, no duplicates", () => {
    const store = new CommuteStore(tempFile());
    for (const id of ["1", "2", "3", "4", "5", "6"]) {
      store.setOnDemand(stop(id));
    }
    store.setOnDemand(stop("3"));
    const data = store.read();
    expect(data.onDemand).toEqual(stop("3"));
    expect(data.recent.map((t) => t.id)).toEqual(["3", "6", "5", "4", "2"]);
    expect(data.recent).toHaveLength(RECENT_MAX);
  });
});

describe("locationToTarget", () => {
  it("maps BVG stops, addresses and places", () => {
    expect(
      locationToTarget({
        type: "stop",
        id: "900100013",
        name: "U Spittelmarkt (Berlin)",
        location: { latitude: 52.51, longitude: 13.4 },
      })
    ).toEqual({ type: "stop", id: "900100013", name: "U Spittelmarkt (Berlin)", latitude: 52.51, longitude: 13.4 });
    expect(
      locationToTarget({ type: "location", id: "991018807", latitude: 52.5, longitude: 13.4, address: "Torstraße 10, Berlin-Mitte" })
    ).toEqual({ type: "address", name: "Torstraße 10, Berlin-Mitte", latitude: 52.5, longitude: 13.4 });
    expect(
      locationToTarget({ type: "location", id: "980134489", latitude: 52.5, longitude: 13.4, name: "Kulturbrauerei", poi: true })
    ).toEqual({ type: "poi", id: "980134489", name: "Kulturbrauerei", latitude: 52.5, longitude: 13.4 });
    expect(locationToTarget({ type: "something" })).toBeNull();
  });
});

describe("isCommuteRoute", () => {
  it("accepts commute/<person> as a HUD module", () => {
    expect(isCommuteRoute("commute/helena")).toBe(true);
    expect(isCommuteRoute("commute/")).toBe(false);
    expect(isCommuteRoute("commute/../x")).toBe(false);
  });
});
