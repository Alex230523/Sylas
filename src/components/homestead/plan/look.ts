import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/**
 * Le « rendu soigné » du plan 3D (30/12/2026, demande d'Alex) : ce qui donne du volume à la maquette sans
 * toucher à sa géométrie.
 *   - un ciel en dégradé qui éclaire la scène (lumière d'ambiance), au lieu d'un fond uni ;
 *   - un réglage des tons « neutre » : les blancs ne sont plus délavés, les couleurs du plan restent justes ;
 *   - des ombres de contact (occlusion ambiante) dans les angles, sous les débords, au pied des murs.
 *
 * Rien n'est téléchargé : le ciel et les matières sont dessinés par le code. Le rendu « simple » garde le
 * dessin d'avant, pour un appareil qui peinerait.
 */
export type Quality = "simple" | "soigne";

type SkyKind = "day" | "low" | "night";

/**
 * `top` et `horizon` : le fond que l'on voit. `ambient` : la couleur de la lumière d'ambiance (ciel, horizon,
 * sol), plus neutre que le fond — un ciel bien bleu qui éclairerait tel quel bleuirait l'herbe et les murs.
 */
const SKIES: Record<SkyKind, { top: string; horizon: string; ambient: [string, string, string]; light: number }> = {
  day: { top: "#9CC0EC", horizon: "#EEF3F8", ambient: ["#C9D8EC", "#F3F0EA", "#A9AB98"], light: 1 },
  low: { top: "#8AA3D2", horizon: "#F7E2CB", ambient: ["#B9C3DC", "#F5DDC4", "#A39A8A"], light: 0.7 },
  night: { top: "#1D2A4A", horizon: "#42506F", ambient: ["#2B3B62", "#4A5878", "#23272E"], light: 0.2 },
};

export const skyKind = (elevation: number): SkyKind => (elevation <= 0 ? "night" : elevation < 12 ? "low" : "day");

/** Le fond : un dégradé vertical, du ciel à l'horizon. */
function backdrop(kind: SkyKind): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const sky = SKIES[kind];
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, sky.top);
  gradient.addColorStop(0.62, sky.horizon);
  gradient.addColorStop(1, sky.horizon);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** La lumière d'ambiance : une sphère en dégradé (ciel, horizon, sol), filtrée une fois pour les matières. */
function environment(renderer: THREE.WebGLRenderer, kind: SkyKind): THREE.Texture {
  const sky = SKIES[kind];
  const geometry = new THREE.SphereGeometry(50, 24, 16);
  const top = new THREE.Color(sky.ambient[0]);
  const horizon = new THREE.Color(sky.ambient[1]);
  const ground = new THREE.Color(sky.ambient[2]);
  const colors: number[] = [];
  const pos = geometry.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / 50;
    const c = h >= 0 ? horizon.clone().lerp(top, Math.min(1, h * 1.6)) : horizon.clone().lerp(ground, Math.min(1, -h * 4));
    colors.push(c.r * sky.light, c.g * sky.light, c.b * sky.light);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.04).texture;
  pmrem.dispose();
  geometry.dispose();
  return texture;
}

/**
 * Un navigateur sans carte graphique dessine en logiciel (machine virtuelle, bureau à distance, vieux poste) :
 * les ombres de contact y coûtent plusieurs images. On les y laisse de côté ; ciel, matières et ombres restent.
 */
export function softwareRendering(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Ombres de contact : pour chaque point de l'image, on regarde autour de lui (dans un disque de `radius` mètres)
 * si de la matière le surplombe ; plus il y en a, plus le point s'assombrit. Tout se lit dans la profondeur de
 * l'image déjà dessinée : la scène n'est pas redessinée. (Three.js 0.188 n'a plus de passe d'occlusion pour
 * WebGL : celle-ci est écrite ici, en une cinquantaine de lignes.)
 */
const AO_FRAGMENT = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 projection;
  uniform mat4 projectionInverse;
  uniform float radius;
  uniform float strength;
  varying vec2 vUv;
  const int SAMPLES = 12;

  vec3 viewPosition(vec2 uv) {
    float depth = texture2D(tDepth, uv).x;
    vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = projectionInverse * clip;
    return view.xyz / view.w;
  }

  void main() {
    if (texture2D(tDepth, vUv).x >= 1.0) {
      gl_FragColor = vec4(1.0);
      return;
    }
    vec3 p = viewPosition(vUv);
    vec3 n = normalize(cross(dFdx(p), dFdy(p)));
    // Le disque de recherche, ramené en fraction d'écran à la distance du point.
    float reach = radius * projection[1][1] / (-p.z * 2.0);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float occlusion = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float turn = (float(i) + jitter) * 2.39996323;
      float far = sqrt((float(i) + 0.5) / float(SAMPLES));
      vec2 offset = vec2(cos(turn), sin(turn)) * far * reach;
      offset.x *= projection[0][0] / projection[1][1];
      vec3 v = viewPosition(vUv + offset) - p;
      float d2 = dot(v, v);
      // Hors de portée : un bâtiment lointain n'assombrit pas le sol ; le biais évite qu'une face s'ombre elle-même.
      occlusion += step(d2, radius * radius) * max(0.0, dot(v, n) - 0.012 * -p.z) / (d2 + 0.0001);
    }
    float ao = clamp(1.0 - strength * radius * occlusion / float(SAMPLES), 0.0, 1.0);
    gl_FragColor = vec4(vec3(ao), 1.0);
  }
`;

/** Flou de l'ombre de contact, qui ne déborde pas d'un objet sur celui de derrière (il compare les profondeurs). */
const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    float centre = texture2D(tDepth, vUv).x;
    float total = 0.0;
    float weight = 0.0;
    for (int x = -2; x <= 2; x++) {
      for (int y = -2; y <= 2; y++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * texel;
        float w = 1.0 - step(0.0006, abs(texture2D(tDepth, uv).x - centre));
        total += texture2D(tAo, uv).x * w;
        weight += w;
      }
    }
    gl_FragColor = vec4(vec3(weight > 0.0 ? total / weight : 1.0), 1.0);
  }
`;

/** L'image finale : la scène, assombrie par l'ombre de contact, puis réglée (tons, couleurs d'écran). */
const COMPOSE_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  varying vec2 vUv;
  void main() {
    vec3 color = texture2D(tScene, vUv).rgb * texture2D(tAo, vUv).x;
    // Le ciel garde ses couleurs telles quelles, comme dans le rendu direct : seule la scène passe par le réglage des tons.
    #ifdef TONE_MAPPING
    if (texture2D(tDepth, vUv).x < 1.0) color = toneMapping(color);
    #endif
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

type Pipeline = {
  scene: THREE.WebGLRenderTarget;
  ao: THREE.WebGLRenderTarget;
  blurred: THREE.WebGLRenderTarget;
  aoPass: FullScreenQuad;
  blurPass: FullScreenQuad;
  composePass: FullScreenQuad;
};

export class Look {
  quality: Quality = "soigne";
  private pipeline: Pipeline | null = null;
  private skies = new Map<SkyKind, { backdrop: THREE.Texture; environment: THREE.Texture }>();
  private kind: SkyKind = "day";
  /** Durée du dernier rendu complet : au-delà d'une image fluide, on allège pendant le geste. */
  private lastFullMs = 0;
  private width = 1;
  private height = 1;
  private radius = 1.5;
  /** Ombres de contact permises sur cet appareil (voir `softwareRendering`). */
  contactShadows: boolean;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private plain: THREE.Color,
  ) {
    this.contactShadows = !softwareRendering(renderer);
    this.apply();
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.apply();
  }

  setSun(elevation: number): void {
    this.kind = skyKind(elevation);
    this.apply();
  }

  /** Part de lumière du ciel (1 en plein jour) : les traits du plan, qui ne reçoivent pas la lumière, s'y accordent. */
  get daylight(): number {
    return this.quality === "simple" ? 1 : SKIES[this.kind].light;
  }

  /** Portée des ombres de contact, en mètres : assez pour un débord de toit, pas pour assombrir une cour. */
  setScale(sceneSize: number): void {
    this.radius = Math.min(3, Math.max(1, sceneSize / 26));
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.sizePipeline();
  }

  /** `moving` : pendant un geste. Si le rendu complet est trop lent pour suivre le doigt, on saute les ombres de contact. */
  render(moving = false): void {
    const p = this.pipeline;
    if (this.quality === "simple" || !this.contactShadows || !p || (moving && this.lastFullMs > 28)) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const start = performance.now();
    const renderer = this.renderer;
    // 1. La scène, dans une image intermédiaire qui garde sa profondeur (sans réglage des tons : il vient à la fin).
    renderer.setRenderTarget(p.scene);
    renderer.render(this.scene, this.camera);
    // 2. L'ombre de contact, à demi-définition, puis son flou.
    const ao = p.aoPass.material as THREE.ShaderMaterial;
    ao.uniforms.projection!.value.copy(this.camera.projectionMatrix);
    ao.uniforms.projectionInverse!.value.copy(this.camera.projectionMatrixInverse);
    ao.uniforms.radius!.value = this.radius;
    renderer.setRenderTarget(p.ao);
    p.aoPass.render(renderer);
    renderer.setRenderTarget(p.blurred);
    p.blurPass.render(renderer);
    // 3. Le tout à l'écran.
    renderer.setRenderTarget(null);
    p.composePass.render(renderer);
    this.lastFullMs = performance.now() - start;
  }

  private apply(): void {
    if (this.quality === "simple") {
      // Le dessin d'avant : fond uni, pas de lumière de ciel, couleurs telles quelles.
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1;
      this.scene.background = this.plain;
      this.scene.environment = null;
      return;
    }
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    let sky = this.skies.get(this.kind);
    if (!sky) {
      sky = { backdrop: backdrop(this.kind), environment: environment(this.renderer, this.kind) };
      this.skies.set(this.kind, sky);
    }
    this.scene.background = sky.backdrop;
    this.scene.environment = sky.environment;
    this.scene.environmentIntensity = 0.55;
    if (this.contactShadows && !this.pipeline) this.buildPipeline();
  }

  private buildPipeline(): void {
    // Quatre échantillons par pixel : les arêtes restent nettes malgré le passage par une image intermédiaire.
    const scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    scene.depthTexture = new THREE.DepthTexture(1, 1);
    const small = () => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const ao = small();
    const blurred = small();
    const shader = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new FullScreenQuad(
        new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false }),
      );
    this.pipeline = {
      scene,
      ao,
      blurred,
      aoPass: shader(AO_FRAGMENT, {
        tDepth: { value: scene.depthTexture },
        projection: { value: new THREE.Matrix4() },
        projectionInverse: { value: new THREE.Matrix4() },
        radius: { value: this.radius },
        strength: { value: 1.1 },
      }),
      blurPass: shader(BLUR_FRAGMENT, {
        tAo: { value: ao.texture },
        tDepth: { value: scene.depthTexture },
        texel: { value: new THREE.Vector2() },
      }),
      composePass: shader(COMPOSE_FRAGMENT, {
        tScene: { value: scene.texture },
        tAo: { value: blurred.texture },
        tDepth: { value: scene.depthTexture },
      }),
    };
    this.sizePipeline();
  }

  /**
   * Les ombres de contact se calculent à demi-définition : elles sont floues par nature, on ne voit pas la
   * différence, et c'est quatre fois moins de points à calculer.
   */
  private sizePipeline(): void {
    const p = this.pipeline;
    if (!p) return;
    const ratio = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.round(this.width * ratio));
    const h = Math.max(1, Math.round(this.height * ratio));
    p.scene.setSize(w, h);
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    p.ao.setSize(hw, hh);
    p.blurred.setSize(hw, hh);
    (p.blurPass.material as THREE.ShaderMaterial).uniforms.texel!.value.set(1 / hw, 1 / hh);
  }

  dispose(): void {
    for (const sky of this.skies.values()) {
      sky.backdrop.dispose();
      sky.environment.dispose();
    }
    this.skies.clear();
    const p = this.pipeline;
    if (p) {
      for (const target of [p.scene, p.ao, p.blurred]) target.dispose();
      p.scene.depthTexture?.dispose();
      for (const pass of [p.aoPass, p.blurPass, p.composePass]) {
        pass.material.dispose();
        pass.dispose();
      }
    }
    this.pipeline = null;
    this.scene.background = null;
    this.scene.environment = null;
  }
}
