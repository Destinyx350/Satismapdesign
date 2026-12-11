import { test } from "node:test";
import assert from "node:assert/strict";
import { stationSchedule } from "../js/railview.js";

test("station timetable: one train at the platforms at a time, the rest wait in the bays", () => {
  for (const [trains, trip, bays] of [[1, 300, 0], [2, 120, 1], [3, 200, 2], [5, 260, 4], [8, 300, 4]]) {
    let waited = 0, loaded = 0;
    for (let t = 0; t < 20000; t += 2) {
      const now = stationSchedule({ trains, trip, dwell: 30, bays }, t);
      const atPlatform = now.filter((x) => x.phase === "entering" || x.phase === "loading");
      assert.ok(atPlatform.length <= 1, `${trains} trains: ${atPlatform.length} at the platform at t=${t}`);
      const waiting = now.filter((x) => x.phase === "waiting");
      if (bays) {
        // never two trains in one bay
        const used = waiting.map((x) => x.bay).filter((b) => b > 0);
        assert.equal(new Set(used).size, used.length, `bay shared at t=${t}`);
        for (const b of used) assert.ok(b >= 1 && b <= bays);
      }
      waited += waiting.length;
      loaded += now.filter((x) => x.phase === "loading").length;
    }
    assert.ok(loaded > 0, "trains load");
    if (trains === 1) assert.equal(waited, 0, "a lone train never waits");
  }
});
