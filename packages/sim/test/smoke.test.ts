import { expect, test } from "vitest";
import { SIM_VERSION } from "../src";
test("loads", () => expect(SIM_VERSION).toBe(1));
