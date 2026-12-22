import { isAuthorized, readConfig } from "./auth";

const TOKEN = "t".repeat(32);

describe("readConfig", () => {
  test("is off by default", () => {
    expect(readConfig({})).toBeNull();
  });
  test("is off when either variable is missing or blank", () => {
    expect(readConfig({ COLLECTION_SUMMARY_TOKEN: TOKEN })).toBeNull();
    expect(readConfig({ COLLECTION_SUMMARY_COLLECTION_ID: "c1" })).toBeNull();
    expect(readConfig({ COLLECTION_SUMMARY_TOKEN: "  ", COLLECTION_SUMMARY_COLLECTION_ID: "c1" })).toBeNull();
    expect(readConfig({ COLLECTION_SUMMARY_TOKEN: TOKEN, COLLECTION_SUMMARY_COLLECTION_ID: " " })).toBeNull();
  });
  test("is off when the token is shorter than 32 characters", () => {
    expect(readConfig({ COLLECTION_SUMMARY_TOKEN: "t".repeat(31), COLLECTION_SUMMARY_COLLECTION_ID: "c1" })).toBeNull();
  });
  test("is on with both set", () => {
    expect(readConfig({ COLLECTION_SUMMARY_TOKEN: TOKEN, COLLECTION_SUMMARY_COLLECTION_ID: "c1" })).toStrictEqual({
      token: TOKEN,
      collectionId: "c1",
    });
  });
});

describe("isAuthorized", () => {
  test("accepts the right bearer token", () => {
    expect(isAuthorized(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(isAuthorized(`bearer ${TOKEN}`, TOKEN)).toBe(true);
  });
  test.each([null, "", "Bearer", "Bearer ", `Bearer ${"x".repeat(32)}`, `Bearer ${TOKEN}x`, TOKEN, `Basic ${TOKEN}`])(
    "rejects %p",
    (header) => {
      expect(isAuthorized(header, TOKEN)).toBe(false);
    }
  );
});
