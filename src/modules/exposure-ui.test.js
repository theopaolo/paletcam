import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { createExposureUiController } from "./exposure-ui.js";
import { FakeElement, installFakeDom } from "./test-support/fake-dom.js";

function findByClass(root, className) {
  if (root.classList?.contains(className)) {
    return root;
  }

  for (const child of root.children ?? []) {
    const match = findByClass(child, className);
    if (match) {
      return match;
    }
  }

  return null;
}

describe("createExposureUiController", () => {
  const originalVibrate = globalThis.navigator?.vibrate;
  let uninstallFakeDom = () => {};

  beforeEach(() => {
    uninstallFakeDom = installFakeDom();

    if (globalThis.navigator) {
      Object.defineProperty(globalThis.navigator, "vibrate", {
        configurable: true,
        value() {},
      });
    }
  });

  afterEach(() => {
    uninstallFakeDom();

    if (globalThis.navigator) {
      Object.defineProperty(globalThis.navigator, "vibrate", {
        configurable: true,
        value: originalVibrate,
      });
    }
  });

  test("meters at the tapped point and drops any previous EV offset", async () => {
    const overlayHost = new FakeElement("div");
    overlayHost.setBoundingRect({ height: 640, left: 0, top: 0, width: 360 });

    const meteringPoints = [];
    const cameraController = {
      applyExposureCompensation() {
        return Promise.resolve(true);
      },
      getCurrentExposureCompensation() {
        return 0;
      },
      getExposureCapabilities() {
        return { min: -2, max: 2, step: 0.1 };
      },
      setMeteringPoint(point) {
        meteringPoints.push(point);
        return Promise.resolve(true);
      },
      supportsMeteringPointSelection() {
        return true;
      },
    };

    const exposureUi = createExposureUiController({ cameraController, overlayHost });
    exposureUi.initialize();
    exposureUi.syncCapabilities();
    exposureUi.bindEvents();

    const meterLayer = findByClass(overlayHost, "camera-meter-layer");
    meterLayer.setBoundingRect({ height: 640, left: 0, top: 0, width: 360 });
    const reticle = findByClass(overlayHost, "camera-meter-reticle");
    const evReadout = findByClass(overlayHost, "camera-meter-ev");

    exposureUi.handleExposureChange(0.8);
    expect(evReadout.textContent).toBe("+0.8");

    meterLayer.dispatch("pointerdown", { clientX: 90, clientY: 160, pointerId: 1 });
    await Promise.resolve();

    expect(meteringPoints).toEqual([{ x: 0.25, y: 0.25 }]);
    expect(reticle.classList.contains("is-visible")).toBe(true);
    expect(reticle.style.left).toBe("25%");
    expect(reticle.style.top).toBe("25%");
    expect(evReadout.textContent).toBe("0.0");

    // A drag across 60% of the 640px preview spans the full -2..+2 range, so
    // 96px up is a quarter of the positive half.
    meterLayer.dispatch("pointermove", { clientY: 64, pointerId: 1 });
    await Promise.resolve();

    expect(reticle.classList.contains("is-adjusting")).toBe(true);
    expect(evReadout.textContent).toBe("+1.0");

    meterLayer.dispatch("pointerup", { pointerId: 1 });
  });

  test("reverts optimistic exposure after a rejected apply and retries the same EV request", async () => {
    const overlayHost = new FakeElement("div");
    overlayHost.setBoundingRect({ height: 640, left: 0, top: 0, width: 360 });

    let applyRequestCount = 0;
    /** @type {(result: boolean) => void} */
    let resolveApply = () => {};
    const cameraController = {
      applyExposureCompensation() {
        applyRequestCount += 1;
        return new Promise((resolve) => {
          resolveApply = resolve;
        });
      },
      getCurrentExposureCompensation() {
        return 0;
      },
      getExposureCapabilities() {
        return { min: -2, max: 2, step: 0.1 };
      },
      setMeteringPoint() {
        return Promise.resolve(true);
      },
      supportsMeteringPointSelection() {
        return true;
      },
    };

    const exposureUi = createExposureUiController({
      cameraController,
      overlayHost,
    });
    exposureUi.initialize();
    exposureUi.syncCapabilities();
    exposureUi.bindEvents();

    const meterLayer = findByClass(overlayHost, "camera-meter-layer");
    meterLayer.setBoundingRect({ height: 640, left: 0, top: 0, width: 360 });
    const evReadout = findByClass(overlayHost, "camera-meter-ev");

    meterLayer.dispatch("pointerdown", { clientX: 180, clientY: 320, pointerId: 1 });
    resolveApply(true);
    await Promise.resolve();
    await Promise.resolve();
    applyRequestCount = 0;

    meterLayer.dispatch("pointermove", { clientY: 224, pointerId: 1 });

    expect(evReadout.textContent).toBe("+1.0");
    expect(applyRequestCount).toBe(1);

    resolveApply(false);
    await Promise.resolve();
    await Promise.resolve();

    expect(evReadout.textContent).toBe("0.0");

    meterLayer.dispatch("pointermove", { clientY: 224, pointerId: 1 });

    expect(applyRequestCount).toBe(2);
  });

  test("a taken tap goes to onTap and never meters, a slide still does", () => {
    const overlayHost = new FakeElement("div");
    const meteringPoints = [];
    const taps = [];
    let isTapTaken = true;
    const exposureUi = createExposureUiController({
      cameraController: {
        applyExposureCompensation: () => Promise.resolve(true),
        getCurrentExposureCompensation: () => 0,
        getExposureCapabilities: () => ({ min: -2, max: 2, step: 0.1 }),
        setMeteringPoint(point) {
          meteringPoints.push(point);
          return Promise.resolve(true);
        },
        supportsMeteringPointSelection: () => true,
      },
      overlayHost,
      isTapTaken: () => isTapTaken,
      onTap: (point) => taps.push(point),
    });
    exposureUi.initialize();
    exposureUi.syncCapabilities();
    exposureUi.bindEvents();
    const layer = findByClass(overlayHost, "camera-meter-layer");
    layer.setBoundingRect({ height: 640, left: 0, top: 0, width: 360 });
    const touch = (type, clientX, clientY, pointerId = 1) =>
      layer.dispatch(type, { clientX, clientY, pointerId, isPrimary: pointerId === 1 });

    touch("pointerdown", 90, 160);
    touch("pointermove", 94, 165);
    touch("pointerup", 94, 165);
    expect(taps).toEqual([{ x: 0.25, y: 0.25 }]);
    expect(meteringPoints).toEqual([]);

    touch("pointerdown", 180, 320);
    touch("pointermove", 180, 224);
    touch("pointerup", 180, 224);
    expect(taps).toHaveLength(1);
    expect(meteringPoints).toEqual([{ x: 0.5, y: 0.5 }]);

    // Neither a sideways swipe nor a pinch is a tap.
    touch("pointerdown", 180, 320);
    touch("pointermove", 240, 322);
    touch("pointerup", 240, 322);
    touch("pointerdown", 180, 320);
    touch("pointerdown", 260, 320, 2);
    touch("pointerup", 180, 320);
    touch("pointerup", 260, 320, 2);
    // Nor is the second finger of a pinch whose first one had already slid.
    touch("pointerdown", 180, 320);
    touch("pointermove", 200, 320);
    touch("pointerdown", 260, 320, 2);
    touch("pointerup", 260, 320, 2);
    touch("pointerup", 200, 320);
    expect(taps).toHaveLength(1);
    expect(meteringPoints).toHaveLength(1);

    isTapTaken = false;
    touch("pointerdown", 90, 160);
    touch("pointerup", 90, 160);
    expect(taps).toHaveLength(1);
    expect(meteringPoints).toHaveLength(2);
  });
});
