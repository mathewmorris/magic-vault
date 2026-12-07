import { likeEscape, setReadings } from "./addSearch";

describe("setReadings", () => {
  it("reads a set code after the name", () => {
    expect(setReadings("swiftfoot cma")).toContainEqual({ name: "swiftfoot", set: "cma" });
  });

  it("reads a set code before the name", () => {
    expect(setReadings("CMA swiftfoot boots")).toContainEqual({ name: "swiftfoot boots", set: "cma" });
  });

  it("reads a set code and collector number on their own", () => {
    expect(setReadings("cma 233")).toContainEqual({ name: "", set: "cma", number: "233" });
  });

  it("reads a name, set code and number together", () => {
    expect(setReadings("swiftfoot cma 233")[0]).toStrictEqual({ name: "swiftfoot", set: "cma", number: "233" });
  });

  it("takes collector numbers with letters and dashes", () => {
    expect(setReadings("plst PF19-1")).toContainEqual({ name: "", set: "plst", number: "PF19-1" });
  });

  it("finds nothing in a single word", () => {
    expect(setReadings("terror")).toStrictEqual([]);
  });

  it("never reads a bare set code as a search for the whole set", () => {
    expect(setReadings("cma").every((reading) => reading.name || reading.number)).toBe(true);
  });
});

describe("likeEscape", () => {
  it("escapes LIKE wildcards", () => {
    expect(likeEscape("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
});
