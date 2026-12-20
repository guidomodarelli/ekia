/**
 * Synchronize the local Three.js scene with the HyperFrames playhead.
 * Frame offsets in the job preserve the orbit across adjacent poses.
 * @param {object} job - Trusted poses, compositor matte, frame rate and count.
 * @param {HTMLElement} root - Composition container.
 * @param {object} timeline - Paused GSAP timeline controlled by HyperFrames.
 * @returns {void}
 */
function animateShots({ shots, matte, fps, total }, root, timeline) {
  root.append(window.setBackdrop(matte));
  const sample = { frame: 0 };

  function drawShot() {
    let index = Math.round(sample.frame);
    for (const shot of shots) {
      if (index < shot.frames) {
        window.renderAt({ ...shot, index, fps });
        return;
      }
      index -= shot.frames;
    }
  }

  drawShot();
  timeline.to(sample, {
    frame: total,
    duration: total / fps,
    ease: "none",
    onUpdate: drawShot,
  }, 0);
}
