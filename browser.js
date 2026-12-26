// Entry point of dist/browser.min.js, for <script> tags: defines a global TurboSerial.
import TurboSerial from "./index.js";
globalThis.TurboSerial = TurboSerial;
