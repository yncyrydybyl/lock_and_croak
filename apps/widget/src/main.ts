/*
 * Lock & Croak - entry (scaffold). The room connection, Store and renderer follow in later steps;
 * for now this only proves that the widget builds against @lockcroak/sim.
 */
import "@fontsource/fredoka/600.css";
import "@fontsource/nunito/600.css";
import { SIM_VERSION } from "@lockcroak/sim";

const s = document.getElementById("splash");
if (s) s.dataset.sim = String(SIM_VERSION);
