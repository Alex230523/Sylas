import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";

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

export class Look {
  quality: Quality = "soigne";
  private composer: EffectComposer | null = null;
  private ao: GTAOPass | null = null;
  private skies = new Map<SkyKind, { backdrop: THREE.Texture; environment: THREE.Texture }>();
  private kind: SkyKind = "day";
  /** Durée du dernier rendu complet : au-delà d'une image fluide, on allège pendant le geste. */
  private lastFullMs = 0;
  private width = 1;
  private height = 1;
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

  /** Portée des ombres de contact, en mètres : assez pour un débord de toit, pas pour assombrir une cour. */
  /** Part de lumière du ciel (1 en plein jour) : les traits du plan, qui ne reçoivent pas la lumière, s'y accordent. */
  get daylight(): number {
    return this.quality === "simple" ? 1 : SKIES[this.kind].light;
  }

  setScale(sceneSize: number): void {
    if (this.ao)
      this.ao.updateGtaoMaterial({
        radius: Math.min(3, Math.max(1, sceneSize / 26)),
        distanceExponent: 1,
        thickness: 2,
        scale: 1.9,
        samples: 8,
      });
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(width, height);
    this.sizeContactShadows();
  }

  /** `moving` : pendant un geste. Si le rendu complet est trop lent pour suivre le doigt, on saute les ombres de contact. */
  render(moving = false): void {
    if (this.quality === "simple" || !this.contactShadows || !this.composer || (moving && this.lastFullMs > 28)) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const start = performance.now();
    this.composer.render();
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
    if (this.contactShadows && !this.composer) this.buildComposer();
  }

  private buildComposer(): void {
    const ratio = this.renderer.getPixelRatio();
    // Quatre échantillons par pixel : les arêtes restent nettes malgré le passage par une image intermédiaire.
    const target = new THREE.WebGLRenderTarget(this.width * ratio, this.height * ratio, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new GTAOPass(this.scene, this.camera, this.width, this.height);
    this.ao.blendIntensity = 1;
    this.composer.addPass(this.ao);
    this.composer.addPass(new OutputPass());
    this.sizeContactShadows();
  }

  /**
   * Les ombres de contact se calculent à demi-définition : elles sont floues par nature, on ne voit pas la
   * différence, et c'est quatre fois moins de points à calculer.
   */
  private sizeContactShadows(): void {
    if (!this.ao) return;
    const ratio = this.renderer.getPixelRatio() / 2;
    this.ao.setSize(Math.max(1, Math.round(this.width * ratio)), Math.max(1, Math.round(this.height * ratio)));
  }

  dispose(): void {
    for (const sky of this.skies.values()) {
      sky.backdrop.dispose();
      sky.environment.dispose();
    }
    this.skies.clear();
    this.ao?.dispose();
    this.composer?.dispose();
    this.scene.background = null;
    this.scene.environment = null;
  }
}
