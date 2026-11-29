import { CARD_REGIONS } from "./cardRegions";
import { CARD_HEIGHT, CARD_WIDTH } from "./model";
import { binarizeRgba, COLLECTOR_WHITELIST, interpretOcr, otsuThreshold, planCrop, stretchContrast } from "./ocr";

describe("planCrop", () => {
  test("crops the region and upscales it between 2x and 3x", () => {
    for (const region of Object.values(CARD_REGIONS)) {
      const plan = planCrop(region, CARD_WIDTH, CARD_HEIGHT);
      expect(plan.scale).toBeGreaterThanOrEqual(2);
      expect(plan.scale).toBeLessThanOrEqual(3);
      expect(plan.sx + plan.sw).toBeLessThanOrEqual(CARD_WIDTH);
      expect(plan.sy + plan.sh).toBeLessThanOrEqual(CARD_HEIGHT);
      expect(plan.width).toBe(Math.round(plan.sw * plan.scale));
      expect(plan.height).toBe(Math.round(plan.sh * plan.scale));
    }
  });

  test("aims for the target width when that's within the scale limits", () => {
    const plan = planCrop({ left: 0, top: 0, width: 0.5, height: 0.1 }, 1000, 1000, { targetWidth: 1250 });
    expect(plan.scale).toBe(2.5);
    expect(plan.width).toBe(1250);
  });

  test("clamps the scale for tiny and huge regions", () => {
    expect(planCrop({ left: 0, top: 0, width: 0.1, height: 0.1 }, 100, 100).scale).toBe(3);
    expect(planCrop({ left: 0, top: 0, width: 1, height: 1 }, 4000, 4000).scale).toBe(2);
  });
});

describe("interpretOcr", () => {
  test("cleans the name and parses the collector block", () => {
    const result = interpretOcr("Lightning Bolt ®\n", "0149/249 C\nM11 • EN");
    expect(result.name).toBe("Lightning Bolt");
    expect(result.collector).toMatchObject({ setCode: "m11", collectorNumber: "149", rarity: "C" });
    expect(result.rawTitle).toBe("Lightning Bolt ®\n");
  });

  test("nulls when nothing was read", () => {
    const result = interpretOcr("~ |", "");
    expect(result.name).toBeNull();
    expect(result.collector).toBeNull();
  });
});

test("the collector whitelist covers what the block prints", () => {
  for (const ch of "0157/280 RM21•EN★†a".replace(/ /g, "")) {
    expect(COLLECTOR_WHITELIST).toContain(ch);
  }
});

describe("black-and-white text for the reader", () => {
  test("the cut lands between dark letters and a mid-tone frame", () => {
    const grey = [...Array<number>(30).fill(20), ...Array<number>(70).fill(120)];
    const cut = otsuThreshold(grey);
    expect(cut).toBeGreaterThanOrEqual(20);
    expect(cut).toBeLessThan(120);
  });

  test("dark pixels go black, a red frame goes white", () => {
    // Black letter, red stone, black letter, lighter red stone.
    const pixels = new Uint8ClampedArray([10, 10, 10, 255, 170, 60, 50, 255, 25, 20, 20, 255, 200, 90, 80, 255]);
    binarizeRgba(pixels);
    expect([pixels[0], pixels[4], pixels[8], pixels[12]]).toEqual([0, 255, 0, 255]);
  });
});

describe("stretchContrast", () => {
  const grey = (values: number[]) => {
    const px = new Uint8ClampedArray(values.length * 4);
    values.forEach((v, i) => px.set([v, v, v, 255], i * 4));
    return px;
  };
  const values = (px: Uint8ClampedArray) => Array.from({ length: px.length / 4 }, (_, i) => px[i * 4]!);

  it("spreads dim letters on a dim bar apart", () => {
    // Letters at 60, bar at 150: a lamp-lit webcam crop.
    const px = grey([...Array<number>(50).fill(60), ...Array<number>(50).fill(150)]);
    stretchContrast(px);
    const [letters, bar] = [values(px)[0]!, values(px)[99]!];
    expect(bar - letters).toBeGreaterThan(200);
    expect(px[3]).toBe(255);
  });

  it("caps the stretch on a nearly flat crop", () => {
    const px = grey([...Array<number>(50).fill(120), ...Array<number>(50).fill(130)]);
    stretchContrast(px);
    expect(values(px)[99]! - values(px)[0]!).toBe(30);
  });

  it("leaves a crop with full contrast alone", () => {
    const px = grey([...Array<number>(50).fill(0), ...Array<number>(50).fill(255)]);
    stretchContrast(px);
    expect(values(px)).toEqual([...Array<number>(50).fill(0), ...Array<number>(50).fill(255)]);
  });
});
