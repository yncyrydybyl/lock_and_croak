import { expect, test } from "vitest";

const sources = import.meta.glob<string>("../src/*.ts", { query: "?raw", import: "default", eager: true });

test("the sim never reads a clock, random numbers or the DOM", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(10);
  for (const [file, src] of Object.entries(sources)) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const bad of [/Math\.random/, /Date\.now/, /new Date\b/, /performance\.now/, /\bwindow\./, /\bdocument\./, /localStorage/, /crypto\.getRandomValues/]) {
      expect(bad.test(code), `${file} uses ${bad}`).toBe(false);
    }
  }
});
