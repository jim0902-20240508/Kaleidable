import { clampPage } from './pages.js';

const NOTCH_PIXELS = 100;
const NOTCH_WHEEL_DELTA = 120;
const PIXELS_PER_UNIT = { 0: 1, 1: 40, 2: 800 };
const IDLE_RESET_MS = 200;

export function wheelNotches(distance, deltaY, deltaMode) {
  const pixels = deltaY * (PIXELS_PER_UNIT[deltaMode] ?? 1);
  const accumulated = (Math.sign(pixels) === Math.sign(distance) ? distance : 0) + pixels;
  const notches = Math.trunc(accumulated / NOTCH_PIXELS);
  return { notches, distance: accumulated - notches * NOTCH_PIXELS };
}

function eventNotches(distance, event) {
  if (event.wheelDeltaY) return wheelNotches(distance, (-event.wheelDeltaY / NOTCH_WHEEL_DELTA) * NOTCH_PIXELS, 0);
  return wheelNotches(distance, event.deltaY, event.deltaMode);
}

export function createWheelPaging({ current, count, show, schedule = requestAnimationFrame, unschedule = cancelAnimationFrame }) {
  let distance = 0;
  let lastTime = 0;
  let pending = null;

  const cancel = () => {
    if (pending) unschedule(pending.frame);
    pending = null;
    distance = 0;
  };

  const flush = () => {
    const { from, total, target } = pending;
    pending = null;
    if (current() !== from || count() !== total || target === from) return;
    show(target);
    if (current() !== target) distance = 0;
  };

  const push = (event) => {
    if (event.timeStamp - lastTime > IDLE_RESET_MS) distance = 0;
    lastTime = event.timeStamp;
    const result = eventNotches(distance, event);
    distance = result.distance;
    if (result.notches === 0) return;
    pending ||= { from: current(), total: count(), target: current(), frame: schedule(flush) };
    const wanted = pending.target + result.notches;
    pending.target = clampPage(wanted, pending.total);
    if (pending.target !== wanted) distance = 0;
  };

  const onWheel = (event) => {
    if (event.deltaY === 0 || event.ctrlKey || event.shiftKey || event.target.closest?.('input')) return;
    event.preventDefault();
    push(event);
  };

  return { push, cancel, onWheel, clampPage };
}
