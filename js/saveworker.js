// Web worker: parse a Satisfactory save off the main thread and send back a summary.
import { summariseSave } from "./savefile.js";

self.onmessage = async (e) => {
  const { buffer, nodes, name } = e.data;
  try {
    self.postMessage({ type: "progress", text: "Loading the save reader…" });
    const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
    self.postMessage({ type: "progress", text: "Reading the save (big saves take a few seconds)…" });
    const save = Parser.ParseSave(name || "save", buffer, {
      onProgressCallback: (p, msg) => self.postMessage({ type: "progress", text: msg || `Reading… ${Math.round((p || 0) * 100)}%`, p }),
    });
    self.postMessage({ type: "progress", text: "Finding your miners, factories and railways…" });
    self.postMessage({ type: "done", summary: summariseSave(save, nodes) });
  } catch (err) {
    self.postMessage({ type: "error", message: String(err?.message || err) });
  }
};
