import { Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { type ShipFrame, ShipView } from "./ship.ts";

const idle: ShipFrame = {
  heading: new Quaternion(),
  dt: 1 / 60,
  clock: 0,
  holeRadii: Infinity,
  thrust: 0,
  boostLevel: 0,
  pulseLevel: 0,
  supercruiseLevel: 0,
  boost: false,
  pulse: false,
  light: null,
  warpPhase: "idle",
  warpProgress: 0,
  warpStretch: 0,
  orbitYaw: 0,
  orbitPitch: 0,
  cameraZoom: 1,
  orbiting: false,
};

describe("orbit camera", () => {
  it("keeps the cockpit attached to the heading during free look and hides it on return", () => {
    const view = new ShipView();
    const heading = new Quaternion(0, 1, 0, 0);
    view.update(idle);
    view.toggleCockpit();
    view.update({ ...idle, heading, orbitYaw: 0.6, holeRadii: 10 });
    const cockpit = view.scene.getObjectByName("Cockpit")!;
    expect(cockpit.visible).toBe(true);
    expect(cockpit.quaternion.angleTo(heading)).toBeCloseTo(0);
    expect(view.cameraRotation.angleTo(heading)).toBeGreaterThan(0);
    view.toggleCockpit();
    view.update(idle);
    expect(cockpit.visible).toBe(false);
  });

  it.each([
    [Infinity, 1.45],
    [21, 1.23],
    [10, 1.16],
  ])("magnifies the world through the canopy at %s radii", (holeRadii, ratio) => {
    const view = new ShipView();
    const frame = { ...idle, holeRadii };
    view.setBaseFov(75);
    view.update(frame);
    const chase = view.fov;
    view.toggleCockpit();
    // The projected size of a fixed landmark is proportional to focal length.
    expect(Math.tan((chase * Math.PI) / 360) / Math.tan((view.fov * Math.PI) / 360)).toBeCloseTo(ratio);
    view.toggleCockpit();
    expect(view.fov).toBeCloseTo(chase);
  });

  it.each([Infinity, 10])("zooms the sky and recenters at %s radii", (holeRadii) => {
    const view = new ShipView();
    const frame = { ...idle, holeRadii };
    view.update(frame);
    const resting = view.fov;
    view.toggleCockpit();
    const cockpit = view.fov;
    view.toggleCockpit();
    view.update({ ...frame, cameraZoom: 3 });
    const first = view.fov;
    for (let i = 0; i < 60; i++) {
      view.update(frame);
    }
    expect(first).toBeGreaterThan(resting);
    expect(view.fov).toBeGreaterThan(first);
    const zoomed = view.fov;
    view.toggleCockpit();
    expect(view.fov).toBeCloseTo(cockpit);
    view.update({ ...frame, cameraZoom: 0.6 });
    expect(view.fov).toBeCloseTo(cockpit);
    view.toggleCockpit();
    expect(view.fov).toBeCloseTo(zoomed);
    view.recenter();
    for (let i = 0; i < 60; i++) {
      view.update(frame);
    }
    expect(view.fov).toBeCloseTo(resting);
    view.update({ ...frame, cameraZoom: 0.6 });
    expect(view.fov).toBeLessThan(resting);
  });
});
