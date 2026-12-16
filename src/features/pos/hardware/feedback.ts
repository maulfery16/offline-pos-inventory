/**
 * Short audible/vibration feedback for barcode scans.
 * Uses Web Audio only after a prior user gesture; silently degrades otherwise.
 */
export function scanFeedback(ok: boolean): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ok ? 25 : [60, 40, 60]);
    }
  } catch {
    // ignore vibration failures
  }
  try {
    if (typeof window === 'undefined') return;
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 920 : 220;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.07 : 0.16));
    setTimeout(() => { void ctx.close().catch(() => {}); }, 300);
  } catch {
    // autoplay policy may block audio without a gesture
  }
}
