/**
 * Find the card's 4 corners in a camera frame.
 *
 * Tries, in order: the corner model (DETRPose, ONNX) if it's configured and
 * loads, with its corners snapped to the card's edges (../refineQuad.ts);
 * then OpenCV edge/contour search. When the corner model isn't sure
 * (under POSE_TRUSTED), OpenCV looks too and the outermost of the two wins:
 * a card is the outermost rectangle, while a half-seen card's guess tends to
 * fall inside it. Either way an outline that stopped at a black border's
 * inner edge is grown out to the card's edge (../outerBorder.ts), every
 * outline is squared into a card's rectangle (../squareCard.ts), a sleeve's
 * edge (coloured, and with the plainSleeves flag clear or black) is moved in
 * to the card's (../sleeve.ts), and an
 * outline with nothing card-like inside (a blank sheet of paper) is dropped
 * (../cardContent.ts).
 * Each one that fails to load is
 * logged once and skipped, so the detector always works with whatever's
 * left. When nothing finds a card, callers fall back to `guideDetection`,
 * the on-screen guide rectangle.
 */

import { POSE_MODEL, type PoseModelSpec } from "../model";
import type { RgbaImage } from "../preprocess";
import { quadArea, rectToQuad, type Point, type Quad } from "../geometry";
import { decodePoseOutputs } from "../poseDecode";
import { pickCardQuad, rotatedRectPoints, type ContourCandidate } from "../contourPick";
import { refineQuad } from "../refineQuad";
import { growToOuterBorder } from "../outerBorder";
import { squareCard } from "../squareCard";
import { findInSleeve, type SleeveKind } from "../sleeve";
import { isFeatureEnabled } from "../../featureFlags";
import { cardDetail, cardShapeFit } from "../cardContent";
import { knobs } from "../scoringConfig";
import { cardGuideRect } from "../../scan/cardGuide";
import { createSession, loadOrt, type Ort, type OrtSession } from "./ort";
import {
  float32ToFloat16Bits,
  letterboxTensor,
  numericShape,
  tensorToNumbers,
  type TensorLike,
  type ValueMetadataLike,
} from "./tensorData";
import type { Cv, CvMat } from "./opencv";

export type Detection = {
  quad: Quad;
  score: number;
  source: "pose" | "opencv" | "guide";
  /** How card-shaped the final outline is, 0 to 1 (../cardContent.ts). */
  fit?: number;
  /** How much detail is inside it (../cardContent.ts). */
  detail?: number;
  /** The sleeve the card was found inside, if one showed (../sleeve.ts). */
  sleeve?: SleeveKind;
};

/**
 * The last steps for any outline found: square it into a card's rectangle
 * (../squareCard.ts), find the card inside a sleeve (../sleeve.ts), grow it
 * past a black border (../outerBorder.ts) unless it was in a clear or black
 * sleeve, and
 * drop it when there's no card inside, only something flat like a sheet of
 * paper (../cardContent.ts).
 */
export function finishDetection(
  frame: RgbaImage,
  found: Detection,
  options: { plainSleeves?: boolean } = { plainSleeves: isFeatureEnabled("plainSleeves") },
): Detection | null {
  const inSleeve = findInSleeve(frame, squareCard(frame, found.quad).quad, { plain: options.plainSleeves });
  // Inside a clear or black sleeve the outline is already on the card's outer
  // edge, and a black sleeve on a dark table would read as a black border to
  // grow past, so it isn't grown. A coloured sleeve's band isn't flat and dark,
  // so that works as it always has.
  const plain = inSleeve.kind === "clear" || inSleeve.kind === "black";
  const quad = plain ? inSleeve.quad : growToOuterBorder(frame, inSleeve.quad);
  const detail = cardDetail(frame, quad);
  if (detail < knobs.CARD_MIN_DETAIL) return null;
  return { ...found, quad, fit: cardShapeFit(quad), detail, ...(inSleeve.kind ? { sleeve: inSleeve.kind } : {}) };
}

export type CardDetector = {
  readonly kinds: ("pose" | "opencv")[];
  detect(frame: RgbaImage): Promise<Detection | null>;
  dispose(): void;
};

/** The on-screen guide as a detection, so callers always have something to warp. */
export function guideDetection(frameWidth: number, frameHeight: number): Detection {
  return { quad: rectToQuad(cardGuideRect(frameWidth, frameHeight)), score: 0, source: "guide" };
}

const warned = new Set<string>();
function warnOnce(key: string, message: string, error?: unknown) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message, error ?? "");
}

// ---------------------------------------------------------------------------
// Pose model

/** At or above this the corner model's outline is taken without a second look from OpenCV. */
export const POSE_TRUSTED = 0.7;

type PoseRunner = (frame: RgbaImage) => Promise<Detection | null>;

async function createPoseRunner(spec: PoseModelSpec): Promise<{ run: PoseRunner; release: () => void }> {
  const [ort, session] = await Promise.all([loadOrt(), createSession(spec.url)]);
  return { run: poseRunnerFor(ort, session, spec), release: () => void session.release() };
}

function poseRunnerFor(ort: Ort, session: OrtSession, spec: PoseModelSpec): PoseRunner {
  const inputName = session.inputNames[0];
  if (!inputName) throw new Error("Pose model has no inputs");
  const meta = (session.inputMetadata as readonly ValueMetadataLike[] | undefined)?.find(
    (m) => m.name === inputName,
  );
  const shape = numericShape(meta?.shape);
  const size = shape.length === 4 && shape[2] && shape[2] === shape[3] ? shape[2] : spec.inputSize;
  if (size !== spec.inputSize) {
    console.warn(`Pose model wants ${size}px input, not ${spec.inputSize}px; using ${size}.`);
  }
  const half = meta?.type === "float16";

  return async (frame) => {
    const { data, letterbox } = letterboxTensor(frame, size);
    const input = half
      ? new ort.Tensor("float16", float32ToFloat16Bits(data), [1, 3, size, size])
      : new ort.Tensor("float32", data, [1, 3, size, size]);
    const results = await session.run({ [inputName]: input });
    const outputs: Record<string, { dims: readonly number[]; data: ArrayLike<number> }> = {};
    try {
      for (const [name, value] of Object.entries(results)) {
        const tensor = value as unknown as TensorLike;
        try {
          outputs[name] = { dims: tensor.dims, data: tensorToNumbers(tensor) };
        } catch {
          // A non-numeric output (strings, bools); not one we need.
        }
      }
    } finally {
      input.dispose();
      for (const value of Object.values(results)) value.dispose();
    }
    const decoded = decodePoseOutputs(outputs, { inputSize: size, letterbox });
    return decoded && { quad: decoded.quad, score: decoded.score, source: "pose" };
  };
}

// ---------------------------------------------------------------------------
// OpenCV

/** Work on frames no larger than this; edges don't need more. */
const OPENCV_MAX_SIDE = 640;
/** Look at this many of the largest contours per pass. */
const OPENCV_TOP_CONTOURS = 6;

function contourPoints(mat: CvMat): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < mat.rows; i++) points.push({ x: mat.data32S[i * 2]!, y: mat.data32S[i * 2 + 1]! });
  return points;
}

/** 4-corner polygons and bounding boxes of the biggest contours in a binary image. */
function contourCandidates(cv: Cv, binary: CvMat, scale: number): ContourCandidate[] {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  const out: ContourCandidate[] = [];
  try {
    cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const sized: { index: number; area: number }[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      sized.push({ index: i, area: cv.contourArea(contour) });
      contour.delete();
    }
    sized.sort((a, b) => b.area - a.area);
    for (const { index, area } of sized.slice(0, OPENCV_TOP_CONTOURS)) {
      const contour = contours.get(index);
      const approx = new cv.Mat();
      try {
        cv.approxPolyDP(contour, approx, 0.02 * cv.arcLength(contour, true), true);
        if (approx.rows === 4) {
          out.push({ kind: "poly", points: contourPoints(approx).map((p) => ({ x: p.x / scale, y: p.y / scale })) });
        }
        const rect = cv.minAreaRect(contour);
        out.push({
          kind: "minAreaRect",
          points: rotatedRectPoints(rect).map((p) => ({ x: p.x / scale, y: p.y / scale })),
          contourArea: area / (scale * scale),
        });
      } finally {
        approx.delete();
        contour.delete();
      }
    }
  } finally {
    contours.delete();
    hierarchy.delete();
  }
  return out;
}

/** One OpenCV pass over a frame. Exported for tests that load OpenCV in Node. */
export function opencvDetect(cv: Cv, frame: RgbaImage): Detection | null {
  const scale = Math.min(1, OPENCV_MAX_SIDE / Math.max(frame.width, frame.height));
  const mats: CvMat[] = [];
  const track = <T extends CvMat>(mat: T): T => {
    mats.push(mat);
    return mat;
  };
  try {
    const src = track(cv.matFromImageData(frame));
    let small = src;
    if (scale < 1) {
      small = track(new cv.Mat());
      const w = Math.max(1, Math.round(frame.width * scale));
      const h = Math.max(1, Math.round(frame.height * scale));
      cv.resize(src, small, new cv.Size(w, h), 0, 0, cv.INTER_AREA);
    }
    const gray = track(new cv.Mat());
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
    const blurred = track(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);

    // Pass 1: edges. Dilating closes small gaps in the card's outline.
    const edges = track(new cv.Mat());
    cv.Canny(blurred, edges, 50, 150);
    const kernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    const dilated = track(new cv.Mat());
    cv.dilate(edges, dilated, kernel);
    const candidates = contourCandidates(cv, dilated, scale);

    let pick = pickCardQuad(candidates, frame.width, frame.height);
    if (!pick || pick.kind !== "poly") {
      // Pass 2: Otsu threshold, for low-contrast edges (e.g. a card on a pale table).
      const binary = track(new cv.Mat());
      cv.threshold(blurred, binary, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
      pick = pickCardQuad([...candidates, ...contourCandidates(cv, binary, scale)], frame.width, frame.height);
    }
    return pick && { quad: pick.quad, score: pick.score, source: "opencv" };
  } finally {
    for (const mat of mats) mat.delete();
  }
}

// ---------------------------------------------------------------------------

function contains(quad: Quad, p: Point): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const s = Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    if (s === 0) continue;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/**
 * The larger of two outlines of the same card (either may be missing). The
 * larger one only wins when it surrounds the other's centre, so OpenCV
 * finding a book or the mat's edge elsewhere can't pull the outline away.
 */
export function outermost(a: Detection | null, b: Detection | null): Detection | null {
  if (!a || !b) return a ?? b;
  const [small, large] = quadArea(b.quad) > quadArea(a.quad) ? [a, b] : [b, a];
  const c = {
    x: small.quad.reduce((sum, p) => sum + p.x, 0) / 4,
    y: small.quad.reduce((sum, p) => sum + p.y, 0) / 4,
  };
  return contains(large.quad, c) ? large : a;
}

export async function createCardDetector(
  options: { pose?: PoseModelSpec | null; useOpenCv?: boolean } = {},
): Promise<CardDetector> {
  const poseSpec = options.pose === undefined ? POSE_MODEL : options.pose;
  const useOpenCv = options.useOpenCv ?? true;

  const [pose, opencv] = await Promise.all([
    poseSpec
      ? createPoseRunner(poseSpec).catch((error: unknown) => {
          warnOnce("pose-load", "Card corner model didn't load; using OpenCV only.", error);
          return null;
        })
      : Promise.resolve(null),
    // Keep OpenCV in its wrapper until we're out of the promise chain: the
    // module has its own `then`, so resolving a promise with it re-resolves
    // forever and freezes the tab (see ./opencv.ts).
    useOpenCv
      ? import("./opencv")
          .then((mod) => mod.loadOpenCv())
          .catch((error: unknown) => {
            warnOnce("opencv-load", "OpenCV didn't load; card edge detection is off.", error);
            return null;
          })
      : Promise.resolve(null),
  ]);
  const cv = opencv?.cv ?? null;

  const kinds: ("pose" | "opencv")[] = [];
  if (pose) kinds.push("pose");
  if (cv) kinds.push("opencv");
  let disposed = false;

  return {
    kinds,
    async detect(frame) {
      if (disposed) throw new Error("Detector was disposed");
      let fromPose: Detection | null = null;
      if (pose) {
        try {
          const found = await pose.run(frame);
          // The model's corners can be several percent off; snap them to the card's edges.
          if (found) fromPose = finishDetection(frame, { ...found, quad: refineQuad(frame, found.quad) });
        } catch (error) {
          warnOnce("pose-run", "Card corner model failed on a frame.", error);
        }
      }
      if (fromPose && fromPose.score >= POSE_TRUSTED) return fromPose;
      let fromOpenCv: Detection | null = null;
      if (cv) {
        try {
          const found = opencvDetect(cv, frame);
          if (found) fromOpenCv = finishDetection(frame, found);
        } catch (error) {
          warnOnce("opencv-run", "OpenCV card detection failed on a frame.", error);
        }
      }
      return outermost(fromPose, fromOpenCv);
    },
    dispose() {
      disposed = true;
      pose?.release();
    },
  };
}
