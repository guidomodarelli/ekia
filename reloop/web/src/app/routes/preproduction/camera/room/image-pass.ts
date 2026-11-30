/**
 * How the room's stage puts each view on the screen: the room is drawn into an image of its own (smaller than the
 * screen when the computer needs it to be light, with soft edges from multisampling when it can) and this pass draws
 * that image to the screen, scaled smoothly, over a soft backdrop (Reloop's background, warmed) where the room ends.
 */
import {
  Color,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D source;
  uniform vec3 backgroundTop;
  uniform vec3 backgroundBottom;
  varying vec2 vUv;

  vec3 toSrgb(vec3 linear) {
    vec3 clamped = clamp(linear, 0.0, 1.0);
    return mix(clamped * 12.92, 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, clamped));
  }

  void main() {
    vec4 image = texture2D(source, vUv);
    vec3 backdrop = mix(backgroundBottom, backgroundTop, smoothstep(0.0, 1.0, vUv.y));
    vec2 centered = vUv - 0.5;
    backdrop *= 1.0 - 0.12 * dot(centered, centered);
    // the image comes premultiplied, in linear light; the backdrop is sRGB
    gl_FragColor = vec4(toSrgb(image.rgb + pow(backdrop, vec3(2.2)) * (1.0 - image.a)), 1.0);
  }
`;

/** The pass: where the room is drawn, and how to put that on the screen. */
export interface ImagePass {
  /** The image to draw the room into, at `width` × `height` image pixels, with this many samples for its edges. */
  target(width: number, height: number, samples: number): WebGLRenderTarget;
  /** Draws the image to the renderer's current viewport. */
  present(renderer: WebGLRenderer): void;
  dispose(): void;
}

/**
 * Makes a pass.
 *
 * @param background the page's background (sRGB number): the backdrop's gradient starts from it.
 * @returns the pass.
 */
export function createImagePass(background: number): ImagePass {
  const renderTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
  });
  const top = new Color().setHex(background).convertLinearToSRGB();
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      source: { value: renderTarget.texture },
      backgroundTop: { value: top.clone().lerp(new Color(1, 0.97, 0.92), 0.25) },
      backgroundBottom: { value: top.clone().lerp(new Color(0.93, 0.88, 0.82), 0.6) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(1, 1), material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera();

  return {
    target(width, height, samples) {
      if (renderTarget.samples !== samples) {
        renderTarget.samples = samples;
        renderTarget.dispose(); // made again, with the new samples, the next time it is drawn into
      }
      if (renderTarget.width !== width || renderTarget.height !== height) renderTarget.setSize(width, height);
      return renderTarget;
    },
    present(renderer) {
      renderer.render(scene, camera);
    },
    dispose() {
      renderTarget.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
