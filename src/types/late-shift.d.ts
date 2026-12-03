// The Late Shift package ships types for its JS entry only; its Tailwind
// presets are plain config objects.
declare module "@mathewmorris/late-shift/tailwind-preset-legacy" {
  import { type Config } from "tailwindcss";

  const preset: Partial<Config>;
  export default preset;
}
