import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FURNITURE_STYLES, LINE_KINDS, type Network } from "@/domains/homestead/plan-format";
import { heightAt, levelBases, roofShape, type Point, type Relief } from "@/domains/homestead/plan-geometry";
import type { PlanFlow, PlanLine } from "@/domains/homestead/plan-networks";
import type { PlanPart, TerrainSettings } from "@/domains/homestead/plan";
import { fallbackSpineColor } from "@/domains/inventory/library-format";
import type { FurnitureFronts, FrontSpine } from "@/domains/inventory/library";
import { archSurround, crownBlobs, seeded } from "./details";
import { Look, type Quality } from "./look";
import { boxUvInMeters, roofUvInMeters, surface, type SurfaceKind } from "./surfaces";

/**
 * Scène 3D du plan du Homestead (lot 10, ADR 0037), écrite avec Three.js.
 * Module impératif, chargé seulement par la page du plan (import dynamique) :
 * il dessine ce qu'on lui donne et remonte les clics ; tout l'état (sélection,
 * vue, outils) vit dans le composant React qui l'appelle.
 *
 * Repère du plan : x vers l'est, y vers le sud, z vers le haut. Three.js a
 * l'axe Y vers le haut : un point (x, y, z) du plan devient (x, z, y).
 */

export type Display = "normal" | "ghost" | "hidden";
export type Tool = "select" | "move" | "place" | "line" | "relief";

export type SceneInput = {
  terrain: TerrainSettings;
  relief: Relief | null;
  parts: PlanPart[];
  lines: PlanLine[];
  flows: PlanFlow[];
  /** Nombre de plantes posées dans chaque partie (bacs). */
  plantCounts: Record<string, number>;
  /** Le devant des meubles (lot 12) : étagères et couleur des dos, de gauche à droite. */
  fronts?: FurnitureFronts;
  display: Record<string, Display>;
  view: "plan" | Network;
  selectedId: string | null;
  /** « Sans toits » : on voit les pièces. */
  cutaway: boolean;
  /** Niveau regardé d'un bâtiment : ceux du dessus disparaissent. */
  focus: { buildingId: string; level: number } | null;
  sun: { x: number; y: number; z: number; elevation: number };
};

export type SceneHandlers = {
  onSelect: (partId: string | null) => void;
  onGroundClick: (point: Point) => void;
  onFinishLine: () => void;
  onBrush: (point: Point) => void;
  onBrushEnd: () => void;
  onMove: (partId: string, x: number, y: number) => void;
};

const COLORS = {
  stone: "#D9D3C7",
  render: "#EFEBE4",
  wood: "#C9A57A",
  glass: "#CFE8E4",
  tile: "#C98B6B",
  soil: "#7A5A3C",
  water: "#7FB4F5",
  metal: "#A7AEB8",
  gravel: "#D8D2C4",
  grass: "#A9C89A",
  solar: "#2A4275",
} as const;
const ROOF_TILE = "#C98B6B";
const ROOF_GREEN = "#9DBB8C";
const ROOF_FLAT = "#C9C2B6";
const ACCENT = "#1D4ED8";
const ARCH = "#6E675D";
/** Rendu soigné : pierre de taille des encadrements, soubassement, zinc des gouttières. */
const TRIM = "#DDD6C8";
const PLINTH = "#B5AEA2";
const ZINC = "#8B9199";

/** Rendu soigné : la matière de chaque couleur du plan (tuiles, bardage, pierre…). Les autres restent unies. */
const SURFACE_OF: Record<string, SurfaceKind> = {
  [ROOF_TILE]: "tiles",
  [COLORS.wood]: "planks",
  [COLORS.stone]: "stone",
  [COLORS.render]: "render",
  [COLORS.grass]: "grass",
  [COLORS.gravel]: "gravel",
  [COLORS.soil]: "soil",
};

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, z, y);

export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

type Label = { el: HTMLSpanElement; at: THREE.Vector3 };

export class PlanScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private world = new THREE.Group();
  private sunLight = new THREE.DirectionalLight("#FFF4E0", 2);
  private hemi = new THREE.HemisphereLight("#EEF3FF", "#C8D2BE", 0.9);
  private ground: THREE.Mesh | null = null;
  private labelLayer: HTMLDivElement;
  private labels: Label[] = [];
  private raycaster = new THREE.Raycaster();
  private input: SceneInput | null = null;
  private tool: Tool = "select";
  private placing: { w: number; d: number; h: number; rotation: number } | null = null;
  private preview = new THREE.Group();
  private drawing: Point[] | null = null;
  private hover: Point | null = null;
  private down: { x: number; y: number; partId: string | null; ground: Point | null } | null = null;
  private brushing = false;
  private dragging: { partId: string; group: THREE.Object3D; start: Point; origin: Point } | null = null;
  private partGroups = new Map<string, THREE.Object3D>();
  private observer: ResizeObserver;
  private framed = false;
  private look: Look;
  /** Un geste est en cours (rotation, zoom au doigt) : le rendu peut s'alléger s'il ne suit pas. */
  private moving = false;

  constructor(
    private container: HTMLElement,
    private handlers: SceneHandlers,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.renderer.domElement.style.display = "block";
    container.appendChild(this.renderer.domElement);
    this.labelLayer = document.createElement("div");
    this.labelLayer.className = "plan-labels";
    this.labelLayer.setAttribute("aria-hidden", "true");
    container.appendChild(this.labelLayer);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 4000);
    this.look = new Look(this.renderer, this.scene, this.camera, new THREE.Color("#EEF2F6"));
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener("change", () => this.render());
    this.controls.addEventListener("start", () => (this.moving = true));
    this.controls.addEventListener("end", () => {
      this.moving = false;
      this.render();
    });
    this.sunLight.castShadow = true;
    // 2048 points suffisent depuis que les ombres se cadrent sur le bâti (voir `placeSun`).
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.06;
    this.scene.add(this.hemi, this.sunLight, this.sunLight.target, this.world, this.preview);

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("dblclick", this.onDoubleClick);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  dispose(): void {
    this.observer.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointermove", this.onPointerMove);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("dblclick", this.onDoubleClick);
    this.controls.dispose();
    clear(this.world);
    clear(this.preview);
    this.look.dispose();
    this.renderer.dispose();
    el.remove();
    this.labelLayer.remove();
  }

  // ── Entrées ─────────────────────────────────────────────────────────

  update(input: SceneInput): void {
    this.input = input;
    this.build();
    if (!this.framed) {
      this.frame();
      this.framed = true;
    }
    this.render();
  }

  /** Rendu « soigné » (ciel, matières, ombres de contact) ou « simple » (le dessin d'avant, plus léger). */
  setQuality(quality: Quality): void {
    if (this.look.quality === quality) return;
    this.look.setQuality(quality);
    // Les matières changent avec le rendu : tout se reconstruit.
    if (this.input) {
      this.build();
      this.render();
    }
  }

  setTool(tool: Tool, placing: { w: number; d: number; h: number; rotation: number } | null = null): void {
    this.tool = tool;
    this.placing = tool === "place" ? placing : null;
    this.controls.enabled = true;
    this.drawPreview();
    this.render();
  }

  setDrawing(points: Point[] | null): void {
    this.drawing = points;
    this.drawPreview();
    this.render();
  }

  /** Pendant un coup de pinceau : seul le sol bouge (le reste suit au relâchement). */
  setRelief(relief: Relief): void {
    if (!this.input) return;
    this.input = { ...this.input, relief };
    this.buildGround();
    this.render();
  }

  /** Vue de trois quarts (par défaut) ou vue du dessus. */
  frame(mode: "3d" | "top" = "3d"): void {
    if (!this.input) return;
    const { width: w, depth: d } = this.input.terrain;
    const size = Math.max(w, d);
    const target = v(w / 2, d / 2, 0);
    this.controls.target.copy(target);
    if (mode === "top") this.camera.position.set(w / 2, size * 1.35, d / 2 + 0.01);
    else this.camera.position.set(w / 2 + size * 0.4, size * 0.5, d / 2 + size * 0.72);
    this.camera.lookAt(target);
    this.controls.update();
    this.render();
  }

  /** Amène la vue sur une partie (choisie dans la liste). */
  focusPart(partId: string): void {
    const part = this.input?.parts.find((p) => p.id === partId);
    if (!part) return;
    const target = v(part.x + part.w / 2, part.y + part.d / 2, 0);
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(offset));
    this.controls.update();
    this.render();
  }

  zoom(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor);
    this.camera.position.copy(this.controls.target.clone().add(offset));
    this.controls.update();
    this.render();
  }

  // ── Construction ────────────────────────────────────────────────────

  private groundAt(x: number, y: number): number {
    if (!this.input) return 0;
    return heightAt(this.input.relief, this.input.terrain.reliefStep, x, y);
  }

  private build(): void {
    const input = this.input!;
    clear(this.world);
    this.partGroups.clear();
    this.labels.forEach((l) => l.el.remove());
    this.labels = [];
    this.ground = null;
    // Le soleil d'abord : le ciel qu'il fixe décide de la teinte du quadrillage.
    this.placeSun();
    this.buildGround();
    const dim = input.view !== "plan";
    const tops = input.parts.filter((p) => !p.parentId);
    for (const part of tops) {
      const display = input.display[part.id] ?? "normal";
      if (display === "hidden") continue;
      const group = this.buildPart(part, display, dim);
      group.userData.partId = part.id;
      this.world.add(group);
      this.partGroups.set(part.id, group);
      if (part.kind !== "tree" && part.kind !== "path" && part.kind !== "hedge") {
        this.addLabel(
          part.name,
          v(part.x + part.w / 2, part.y + part.d / 2, this.groundAt(part.x + part.w / 2, part.y + part.d / 2) + part.h + 1.4),
          part.id,
        );
      }
    }
    // Les meubles d'une pièce extérieure ou d'un kiosque se voient toujours ; ceux d'une pièce, avec elle.
    for (const furniture of input.parts.filter((p) => p.kind === "furniture")) {
      const host = input.parts.find((p) => p.id === furniture.parentId);
      if (host && !host.parentId && (input.display[host.id] ?? "normal") !== "hidden")
        this.buildFurniture(furniture, this.groundAt(host.x + host.w / 2, host.y + host.d / 2));
    }
    if (input.cutaway || input.focus) this.buildRooms();
    for (const line of input.lines) {
      if (dim ? line.network === input.view : line.kind === "rigole") this.buildLine(line, dim);
    }
    if (dim) this.buildNodes(input.view as Network);
  }

  private buildGround(): void {
    const input = this.input!;
    const { width: w, depth: d, reliefStep: step } = input.terrain;
    if (this.ground) {
      this.world.remove(this.ground);
      this.ground.geometry.dispose();
      (this.ground.material as THREE.Material).dispose();
    }
    const cols = Math.floor(w / step);
    const rows = Math.floor(d / step);
    const geometry = new THREE.PlaneGeometry(cols * step, rows * step, cols, rows);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate((cols * step) / 2, 0, (rows * step) / 2);
    const pos = geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.groundAt(pos.getX(i), pos.getZ(i)));
    geometry.computeVertexNormals();
    const underground = input.focus !== null && input.focus.level < 0;
    const material = new THREE.MeshStandardMaterial({ color: "#DCE6D2", transparent: underground, opacity: underground ? 0.3 : 1 });
    const grass = this.look.quality === "soigne" && !underground ? surface("grass", this.renderer.capabilities.getMaxAnisotropy()) : null;
    if (grass) {
      // Une herbe un peu plus soutenue : le ciel l'éclaire, elle paraîtrait délavée sinon.
      material.color.set("#C3D3AC");
      material.map = grass.map;
      material.roughness = 1;
      const uv = geometry.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / grass.meters, pos.getZ(i) / grass.meters);
    }
    this.ground = new THREE.Mesh(geometry, material);
    this.ground.receiveShadow = true;
    this.ground.userData.ground = true;
    this.world.add(this.ground);
    // Contours du vrai terrain, quand il y en a.
    if (input.terrain.outline) {
      const pts = input.terrain.outline.map(([x, y]) => v(x, y, this.groundAt(x, y) + 0.05));
      const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#5B6472" }));
      this.world.add(outline);
    }
    // Quadrillage discret tous les 4 m.
    const gridPts: THREE.Vector3[] = [];
    for (let x = 4; x < w; x += 4) gridPts.push(v(x, 0, 0.02), v(x, d, 0.02));
    for (let y = 4; y < d; y += 4) gridPts.push(v(0, y, 0.02), v(w, y, 0.02));
    if (!input.relief) {
      const grid = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(gridPts),
        // Rendu soigné : le quadrillage se fond dans l'herbe, et s'assombrit avec le ciel (un trait ne reçoit
        // pas la lumière : au crépuscule il brillerait).
        new THREE.LineBasicMaterial({
          color: new THREE.Color(this.look.quality === "soigne" ? "#A9BB97" : "#C9D6C0").multiplyScalar(this.look.daylight),
          transparent: true,
          opacity: this.look.quality === "soigne" ? 0.45 : 0.6,
        }),
      );
      this.world.add(grid);
    }
  }

  private placeSun(): void {
    const { sun, terrain } = this.input!;
    const size = Math.max(terrain.width, terrain.depth);
    const center = v(terrain.width / 2, terrain.depth / 2, 0);
    const up = Math.max(sun.z, 0.05);
    const day = sun.elevation > 0;
    const fine = this.look.quality === "soigne";
    this.sunLight.intensity = (day ? 0.6 + 2.2 * Math.sin((Math.min(sun.elevation, 60) * Math.PI) / 180) : 0.12) * (fine ? 1.15 : 1);
    this.sunLight.color.set(day && sun.elevation < 12 ? "#FFD7A8" : "#FFF4E0");
    // En rendu soigné, le ciel éclaire déjà les faces à l'ombre : la lumière d'appoint se fait discrète.
    this.hemi.intensity = (day ? 0.9 : 0.35) * (fine ? 0.3 : 1);
    this.look.setSun(sun.elevation);
    this.look.setScale(size);
    // Les ombres se cadrent sur ce qui est construit, pas sur tout le terrain : à taille de carte égale,
    // elles sont bien plus fines. Sans rien de posé, on garde le terrain entier.
    const box = new THREE.Box3();
    for (const p of this.input!.parts) {
      if (p.parentId || (this.input!.display[p.id] ?? "normal") === "hidden") continue;
      const base = this.groundAt(p.x + p.w / 2, p.y + p.d / 2);
      box.expandByPoint(v(p.x, p.y, base)).expandByPoint(v(p.x + p.w, p.y + p.d, base + p.h + 6));
    }
    const sphere = box.isEmpty() ? new THREE.Sphere(center, size * 0.8) : box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.min(size * 0.8, sphere.radius + 4);
    const direction = new THREE.Vector3(sun.x, up, sun.y).normalize();
    this.sunLight.position.copy(sphere.center.clone().add(direction.multiplyScalar(radius * 2 + 20)));
    this.sunLight.target.position.copy(sphere.center);
    const cam = this.sunLight.shadow.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 1;
    cam.far = radius * 4 + 40;
    cam.updateProjectionMatrix();
  }

  private material(color: string, display: Display, dim: boolean, selected: boolean, opacity = 1): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    if (dim && !selected) c.lerp(new THREE.Color("#FFFFFF"), 0.55);
    const ghost = display === "ghost";
    const alpha = Math.min(opacity, ghost ? 0.35 : dim && !selected ? 0.55 : 1);
    const m = new THREE.MeshStandardMaterial({ color: c, transparent: alpha < 1, opacity: alpha, depthWrite: alpha >= 1 });
    if (selected) m.emissive = new THREE.Color(ACCENT).multiplyScalar(0.22);
    this.dress(m, color, alpha);
    return m;
  }

  /**
   * Rendu soigné : donne à une couleur du plan sa matière (dessin et léger relief), l'eau et le verre reflètent
   * le ciel. En rendu simple, ou pour une partie fantôme, la couleur reste unie.
   */
  private dress(m: THREE.MeshStandardMaterial, color: string, alpha: number): void {
    if (this.look.quality !== "soigne") return;
    if (color === COLORS.water || color === COLORS.glass || color === COLORS.solar) {
      m.roughness = color === COLORS.solar ? 0.25 : 0.08;
      m.metalness = color === COLORS.solar ? 0.4 : 0;
      m.envMapIntensity = 1.8;
      return;
    }
    if (color === COLORS.metal) {
      m.roughness = 0.45;
      m.metalness = 0.6;
      return;
    }
    const kind = SURFACE_OF[color];
    const s = kind && alpha >= 1 ? surface(kind, this.renderer.capabilities.getMaxAnisotropy()) : null;
    if (!s) return;
    m.map = s.map;
    m.bumpMap = s.bump;
    m.bumpScale = s.bumpScale;
    m.roughness = s.roughness;
    m.userData.meters = s.meters;
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, edges: boolean, selected: boolean, display: Display): THREE.Mesh {
    // Un meuble arrive avec une matière par face (un tableau) : il garde ses propres dessins.
    const meters = Array.isArray(material) ? undefined : (material.userData?.meters as number | undefined);
    if (meters && geometry instanceof THREE.BoxGeometry) boxUvInMeters(geometry, meters);
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = display === "normal";
    m.receiveShadow = true;
    if (edges || selected) {
      const line = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry, 30),
        new THREE.LineBasicMaterial({
          color: selected ? ACCENT : display === "ghost" ? "#475569" : "#8A8478",
          transparent: !selected,
          opacity: selected ? 1 : 0.35,
        }),
      );
      m.add(line);
    }
    return m;
  }

  private buildPart(part: PlanPart, display: Display, dim: boolean): THREE.Group {
    const input = this.input!;
    const selected = input.selectedId === part.id;
    const g = new THREE.Group();
    const cx = part.x + part.w / 2;
    const cy = part.y + part.d / 2;
    g.position.copy(v(cx, cy, this.groundAt(cx, cy)));
    g.rotation.y = -(part.rotation * Math.PI) / 180;
    const { w, d, h } = part;
    const mat = (color: string, opacity = 1) => this.material(color, display, dim, selected, opacity);
    const box = (bw: number, bh: number, bd: number, color: string, x = 0, y = 0, z = 0, edges = true, opacity = 1) => {
      const m = this.mesh(new THREE.BoxGeometry(bw, bh, bd), mat(color, opacity), edges, selected, display);
      m.position.set(x, y + bh / 2, z);
      g.add(m);
      return m;
    };
    const color = COLORS[part.material];
    // Les habillages (encadrements, gouttières, feuillages) : seulement en rendu soigné, sur une partie pleine.
    const fine = this.look.quality === "soigne" && display === "normal";
    const trim = fine ? mat(TRIM) : null;

    switch (part.kind) {
      case "building": {
        const levels = [...part.levels].sort((a, b) => a.level - b.level);
        const bases = levelBases(levels);
        const focus = input.focus?.buildingId === part.id ? input.focus.level : null;
        const see = input.cutaway || focus !== null;
        let top = 0;
        for (const l of levels) {
          if (focus !== null && l.level > focus) continue;
          if (l.level < 0 && !see) continue;
          const base = bases.get(l.level)!;
          const shell = box(w, l.heightM, d, color, 0, base, 0, true, see ? (fine ? 0.06 : 0.18) : 1);
          // Rendu soigné, sans toits : l'enveloppe n'est plus qu'un contour, elle ne fait pas d'ombre sur les pièces.
          if (see && fine) shell.castShadow = false;
          if (l.level === 0 && part.arches && !see) this.arches(g, w, d, Math.min(2.2, l.heightM * 0.75), part.arches, 0, mat(ARCH), trim);
          if (fine && !see && l.level >= 0) {
            // Soubassement au pied, bandeau à chaque plancher : la façade se lit étage par étage.
            if (l.level === 0) box(w + 0.1, Math.min(0.4, l.heightM / 4), d + 0.1, PLINTH, 0, base, 0, false);
            else box(w + 0.08, 0.12, d + 0.08, TRIM, 0, base - 0.06, 0, false);
          }
          top = Math.max(top, base + l.heightM);
        }
        if (!see) this.roof(g, part, top, mat, color);
        if (fine && !see) this.gutters(g, part, top, mat(ZINC));
        break;
      }
      case "outdoor_room": {
        box(w, 0.08, d, "#E2DCD1", 0, 0, 0, false);
        const gw = Math.min(2.4, Math.min(w, d) / 4);
        const gal: [number, number, number, number][] = [
          [w, gw, 0, -d / 2 + gw / 2],
          [w, gw, 0, d / 2 - gw / 2],
          [gw, d - 2 * gw, -w / 2 + gw / 2, 0],
          [gw, d - 2 * gw, w / 2 - gw / 2, 0],
        ];
        for (const [bw, bd, x, z] of gal) {
          box(bw, h, bd, color, x, 0, z);
          box(bw + 0.3, 0.18, bd + 0.3, ROOF_TILE, x, h, z, false);
          const sub = new THREE.Group();
          sub.position.set(x, 0, z);
          this.arches(
            sub,
            bw,
            bd,
            Math.min(2, h * 0.75),
            Math.max(1, Math.round((part.arches || 4) * (Math.max(bw, bd) / Math.max(w, d)))),
            0,
            mat(ARCH),
            trim,
          );
          g.add(sub);
        }
        break;
      }
      case "kiosk":
      case "pergola": {
        box(w, 0.15, d, "#E2DCD1", 0, 0, 0, false);
        for (const [x, z] of [
          [-w / 2 + 0.2, -d / 2 + 0.2],
          [w / 2 - 0.2, -d / 2 + 0.2],
          [w / 2 - 0.2, d / 2 - 0.2],
          [-w / 2 + 0.2, d / 2 - 0.2],
        ] as [number, number][]) {
          const post = this.mesh(new THREE.CylinderGeometry(0.12, 0.12, h, 8), mat(COLORS.wood), false, selected, display);
          post.position.set(x, h / 2, z);
          g.add(post);
        }
        if (part.kind === "kiosk") this.roof(g, { ...part, roof: "pyramid" }, h, mat);
        else for (let x = -w / 2; x <= w / 2 + 0.01; x += 0.6) box(0.08, 0.12, d + 0.4, COLORS.wood, x, h, 0, false);
        break;
      }
      case "garden_bed": {
        box(w, h, d, COLORS.wood);
        box(w - 0.2, 0.02, d - 0.2, "#5E4630", 0, h, 0, false);
        const n = Math.min(14, input.plantCounts[part.id] ?? 0);
        for (let i = 0; i < n; i++) {
          const plant = this.mesh(
            new THREE.SphereGeometry(0.28, 10, 8),
            mat(i % 3 === 1 ? "#D9584A" : "#5E9A5E"),
            false,
            selected,
            display,
          );
          plant.position.set(-w / 2 + ((i + 0.5) * w) / n, h + 0.25, 0);
          g.add(plant);
        }
        break;
      }
      case "greenhouse":
        box(w, h, d, COLORS.glass, 0, 0, 0, true, 0.35);
        this.roof(g, part, h, (c) => mat(c === ROOF_TILE ? COLORS.glass : c, 0.4), COLORS.glass);
        break;
      case "tree":
      case "orchard": {
        const trees: [number, number, number, number][] =
          part.kind === "tree"
            ? [[0, 0, w, h]]
            : [
                [-w / 3, -d / 4, 3, 4],
                [0, -d / 4, 3, 4],
                [w / 3, -d / 4, 3, 4],
                [-w / 3, d / 4, 3, 4],
                [0, d / 4, 3, 4],
                [w / 3, d / 4, 3, 4],
              ];
        if (part.kind === "orchard") box(w, 0.04, d, COLORS.grass, 0, 0, 0, false);
        for (const [x, z, tw, th] of trees) {
          const trunk = this.mesh(new THREE.CylinderGeometry(0.15, 0.22, th * 0.4, 8), mat("#7A5A3A"), false, selected, display);
          trunk.position.set(x, th * 0.2, z);
          g.add(trunk);
          const cypress = th / tw >= 2.5;
          if (fine) {
            this.foliage(g, `${part.id}:${x}:${z}`, x, z, tw, th, cypress, mat);
            continue;
          }
          const foliage = this.mesh(new THREE.SphereGeometry(0.5, 14, 10), mat(cypress ? "#4F7A55" : "#9DB48A"), false, selected, display);
          foliage.scale.set(tw * (cypress ? 0.45 : 1), th * (cypress ? 0.9 : 0.55), tw * (cypress ? 0.45 : 1));
          foliage.position.set(x, cypress ? th * 0.55 : th * 0.62, z);
          g.add(foliage);
        }
        break;
      }
      case "hedge":
        box(w, h, d, "#6FA36A");
        break;
      case "pool":
      case "pond":
      case "water_treatment": {
        box(w, h, d, COLORS.stone);
        const water = part.kind === "water_treatment" ? "#9FD3C0" : COLORS.water;
        box(Math.max(0.2, w - 0.6), 0.02, Math.max(0.2, d - 0.6), water, 0, h, 0, false, 0.9);
        if (part.kind !== "pond") {
          for (let i = 0; i < 6; i++) {
            const reed = this.mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 5), mat("#6FA36A"), false, selected, display);
            reed.position.set(-w / 2 + 0.5 + (i % 3) * 0.4, h + 0.5, d / 2 - 0.5 - Math.floor(i / 3) * 0.4);
            g.add(reed);
          }
        }
        break;
      }
      case "fountain":
      case "well":
      case "tank": {
        const r = Math.min(w, d) / 2;
        const body = this.mesh(
          new THREE.CylinderGeometry(r, r, h, 24),
          mat(part.kind === "tank" ? COLORS.metal : COLORS.stone),
          true,
          selected,
          display,
        );
        body.position.y = h / 2;
        g.add(body);
        if (part.kind !== "tank") {
          const water = this.mesh(
            new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.02, 24),
            mat(part.kind === "well" ? "#3B5B7A" : COLORS.water),
            false,
            selected,
            display,
          );
          water.position.y = h + 0.01;
          g.add(water);
        }
        if (part.kind === "fountain") {
          const column = this.mesh(new THREE.CylinderGeometry(0.15, 0.2, h + 0.9, 10), mat(COLORS.stone), false, selected, display);
          column.position.y = (h + 0.9) / 2;
          g.add(column);
        }
        break;
      }
      case "solar": {
        const rows = Math.max(1, Math.round(d / 2));
        for (let i = 0; i < rows; i++) {
          const panel = this.mesh(new THREE.BoxGeometry(w, 0.05, Math.min(1.8, d / rows)), mat(COLORS.solar), true, selected, display);
          panel.rotation.x = 0.44;
          panel.position.set(0, 0.8, -d / 2 + (i + 0.5) * (d / rows));
          g.add(panel);
        }
        break;
      }
      case "path":
      case "terrace":
        box(w, h, d, color, 0, 0, 0, false);
        break;
      default:
        box(w, h, d, color);
        if (part.roof !== "none") this.roof(g, part, h, mat, color);
    }
    g.traverse((o) => (o.userData.partId = part.id));
    return g;
  }

  /** Arcades dessinées sur les faces sud (+Z) et est (+X) d'un volume. */
  private arches(
    g: THREE.Object3D,
    w: number,
    d: number,
    height: number,
    n: number,
    base: number,
    material: THREE.Material,
    trim: THREE.Material | null = null,
  ): void {
    // Rendu soigné : un encadrement de pierre en relief autour de chaque ouverture, qui accroche l'ombre.
    const surround = (aw: number) => {
      const m = new THREE.Mesh(archSurround(aw, height, 0.14, 0.07), trim!);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    const archWidth = (span: number) => Math.min(1.6, (span / n) * 0.6);
    const shape = (aw: number) => {
      const s = new THREE.Shape();
      const straight = Math.max(0.2, height - aw / 2);
      s.moveTo(-aw / 2, 0);
      s.lineTo(-aw / 2, straight);
      s.absarc(0, straight, aw / 2, Math.PI, 0, true);
      s.lineTo(aw / 2, 0);
      return new THREE.ShapeGeometry(s, 12);
    };
    for (let i = 0; i < n; i++) {
      const front = new THREE.Mesh(shape(archWidth(w)), material);
      front.position.set(-w / 2 + ((i + 0.5) * w) / n, base, d / 2 + 0.02);
      g.add(front);
      if (trim) {
        const frame = surround(archWidth(w));
        frame.position.copy(front.position);
        g.add(frame);
      }
      const side = new THREE.Mesh(shape(archWidth(d)), material);
      side.rotation.y = Math.PI / 2;
      side.position.set(w / 2 + 0.02, base, d / 2 - ((i + 0.5) * d) / n);
      g.add(side);
      if (trim) {
        const frame = surround(archWidth(d));
        frame.rotation.y = Math.PI / 2;
        frame.position.copy(side.position);
        g.add(frame);
      }
    }
  }

  /**
   * Rendu soigné : gouttières au bas des pans (deux pans : les deux longs côtés ; quatre pans : tout le tour) et
   * une descente d'eau à un angle. Les cotes reprennent celles de `roofShape` (débord de 40 cm).
   */
  private gutters(g: THREE.Group, part: Pick<PlanPart, "w" | "d" | "roof">, top: number, zinc: THREE.Material): void {
    if (part.roof !== "gable" && part.roof !== "hip") return;
    const o = 0.4;
    const alongX = part.w >= part.d;
    const length = alongX ? part.w : part.d;
    const span = alongX ? part.d : part.w;
    const L = length + 2 * o;
    const S = span + 2 * o;
    const y = top - (Math.min(2.6, S * 0.3) * o) / (S / 2) - 0.05;
    const holder = new THREE.Group();
    if (!alongX) holder.rotation.y = Math.PI / 2;
    const add = (geometry: THREE.BufferGeometry, x: number, py: number, z: number) => {
      const m = new THREE.Mesh(geometry, zinc);
      m.position.set(x, py, z);
      m.castShadow = true;
      m.receiveShadow = true;
      holder.add(m);
    };
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(L + 0.1, 0.1, 0.12), 0, y, side * (S / 2 + 0.04));
      if (part.roof === "hip") add(new THREE.BoxGeometry(0.12, 0.1, S + 0.1), side * (L / 2 + 0.04), y, 0);
    }
    // La descente longe le mur, à un angle de la façade sud.
    add(new THREE.CylinderGeometry(0.05, 0.05, y, 8), length / 2 - 0.25, y / 2, span / 2 + 0.07);
    add(new THREE.BoxGeometry(0.08, 0.08, o), length / 2 - 0.25, y, span / 2 + o / 2 + 0.04);
    g.add(holder);
  }

  /** Rendu soigné : un feuillage en plusieurs masses (arbre rond) ou en fuseau (cyprès), propre à chaque arbre. */
  private foliage(
    g: THREE.Group,
    seed: string,
    x: number,
    z: number,
    tw: number,
    th: number,
    cypress: boolean,
    mat: (color: string) => THREE.MeshStandardMaterial,
  ): void {
    const random = seeded(seed);
    const leaf = (geometry: THREE.BufferGeometry, color: string, shade: number) => {
      const material = mat(color);
      material.color.offsetHSL(0, 0, shade * 0.045);
      material.roughness = 0.95;
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    if (cypress) {
      const body = leaf(new THREE.CylinderGeometry(0.08, 0.5, 1, 12), "#4F7A55", 0);
      body.scale.set(tw * 0.45, th * 0.62, tw * 0.45);
      body.position.set(x, th * 0.38 + th * 0.31, z);
      const foot = leaf(new THREE.SphereGeometry(0.5, 12, 8), "#4F7A55", -0.4);
      foot.scale.set(tw * 0.45, th * 0.3, tw * 0.45);
      foot.position.set(x, th * 0.36, z);
      return;
    }
    const height = th * 0.62;
    const lean = (random() - 0.5) * 0.5;
    for (const blob of crownBlobs(random)) {
      const m = leaf(new THREE.IcosahedronGeometry(blob.r, 2), "#9DB48A", blob.shade);
      m.scale.set(tw, height, tw);
      m.position.set(x + blob.x * tw, th * 0.66 + blob.y * height, z + blob.z * tw);
      m.rotation.y = lean;
    }
  }

  /**
   * Un toit : plat ou végétal (une dalle), pyramide (kiosque), ou de vrais pans
   * (`roofShape`) — deux pans avec leurs pignons dans le plan des murs, quatre
   * pans avec un faîtage plus court, ou un appentis et ses murs. Les pans sont
   * vus des deux côtés : sous le débord, on voit le dessous du toit.
   */
  private roof(
    g: THREE.Group,
    part: Pick<PlanPart, "w" | "d" | "roof">,
    top: number,
    mat: (color: string) => THREE.Material,
    wall: string = ROOF_FLAT,
  ): void {
    const { w, d, roof } = part;
    const o = 0.4;
    if (roof === "none") return;
    if (roof === "flat" || roof === "green") {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.3, roof === "green" ? 0.3 : 0.2, d + 0.3),
        mat(roof === "green" ? ROOF_GREEN : ROOF_FLAT),
      );
      m.position.y = top + 0.12;
      m.castShadow = true;
      g.add(m);
      return;
    }
    if (roof === "pyramid") {
      const size = Math.max(w, d) / 2 + o;
      // Un cône n'a pas de coordonnées de texture en mètres : les tuiles y feraient des bandes. Couleur unie.
      const plain = mat(ROOF_TILE) as THREE.MeshStandardMaterial;
      plain.map = null;
      plain.bumpMap = null;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(size * Math.SQRT2, 1.8, 4), plain);
      cone.rotation.y = Math.PI / 4;
      cone.scale.set((w / 2 + o) / size, 1, (d / 2 + o) / size);
      cone.position.y = top + 0.9;
      cone.castShadow = true;
      g.add(cone);
      return;
    }
    const alongX = w >= d;
    const shape = roofShape(roof, alongX ? w : d, alongX ? d : w, o);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(shape.positions, 3));
    geometry.setIndex([...shape.slope, ...shape.gable]);
    geometry.addGroup(0, shape.slope.length, 0);
    geometry.addGroup(shape.slope.length, shape.gable.length, 1);
    // Sommets séparés par face : sinon les normales se moyennent au faîtage et le toit paraît arrondi.
    const faces = geometry.toNonIndexed();
    geometry.dispose();
    faces.computeVertexNormals();
    if (!alongX) faces.rotateY(Math.PI / 2);
    const tiles = mat(ROOF_TILE);
    if (tiles.userData.meters) roofUvInMeters(faces, tiles.userData.meters as number);
    tiles.side = THREE.DoubleSide;
    const m = new THREE.Mesh(faces, [tiles, mat(wall)]);
    m.position.y = top;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  private buildRooms(): void {
    const input = this.input!;
    for (const room of input.parts.filter((p) => p.parentId && p.kind === "room")) {
      const building = input.parts.find((p) => p.id === room.parentId);
      if (!building || (input.display[building.id] ?? "normal") === "hidden") continue;
      const focus = input.focus?.buildingId === building.id ? input.focus.level : null;
      if (focus !== null && room.level !== focus) continue;
      if (focus === null && !input.cutaway) continue;
      if (focus === null && room.level < 0) continue;
      const level = building.levels.find((l) => l.level === room.level);
      if (!level) continue;
      const base =
        (levelBases(building.levels).get(room.level) ?? 0) + this.groundAt(building.x + building.w / 2, building.y + building.d / 2);
      const display = input.display[room.id] ?? "normal";
      if (display === "hidden") continue;
      const selected = input.selectedId === room.id;
      const g = new THREE.Group();
      g.position.copy(v(room.x + room.w / 2, room.y + room.d / 2, base));
      g.rotation.y = -(room.rotation * Math.PI) / 180;
      const floor = this.mesh(
        new THREE.BoxGeometry(room.w - 0.1, 0.06, room.d - 0.1),
        this.material("#D8CFC2", display, input.view !== "plan", selected),
        false,
        selected,
        display,
      );
      floor.position.y = 0.03;
      g.add(floor);
      if (this.look.quality === "soigne" && display === "normal") {
        // Rendu soigné : de vrais murs, épais et coupés à hauteur d'appui, comme une maquette ouverte. On voit
        // le sol et les meubles de chaque pièce au lieu de les deviner à travers un volume translucide.
        const t = 0.12;
        const cut = Math.min(1.2, level.heightM * 0.9);
        const ow = room.w - 0.1;
        const od = room.d - 0.1;
        const slabs: [number, number, number, number][] = [
          [ow, t, 0, -(od - t) / 2],
          [ow, t, 0, (od - t) / 2],
          [t, od - 2 * t, -(ow - t) / 2, 0],
          [t, od - 2 * t, (ow - t) / 2, 0],
        ];
        for (const [sw, sd, x, z] of slabs) {
          if (sw <= 0 || sd <= 0) continue;
          const wall = this.mesh(
            new THREE.BoxGeometry(sw, cut, sd),
            this.material(COLORS[room.material], display, input.view !== "plan", selected),
            true,
            selected,
            display,
          );
          wall.position.set(x, cut / 2, z);
          g.add(wall);
        }
      } else {
        const walls = this.mesh(
          new THREE.BoxGeometry(room.w - 0.15, level.heightM * 0.9, room.d - 0.15),
          this.material(COLORS[room.material], display, input.view !== "plan", selected, 0.55),
          true,
          selected,
          display,
        );
        walls.position.y = (level.heightM * 0.9) / 2;
        g.add(walls);
      }
      g.traverse((o) => (o.userData.partId = room.id));
      this.world.add(g);
      this.partGroups.set(room.id, g);
      this.addLabel(room.name, v(room.x + room.w / 2, room.y + room.d / 2, base + level.heightM + 0.4), room.id);
      for (const furniture of input.parts.filter((p) => p.parentId === room.id && p.kind === "furniture"))
        this.buildFurniture(furniture, base + 0.06);
    }
  }

  /**
   * Un meuble (lot 12) : un caisson de bois dont la face avant (vers le sud,
   * avant rotation) montre ses étagères et le dos des livres rangés, à leur
   * couleur et à leur épaisseur. Lot 12B : sa forme — une commode fermée
   * (tiroirs), une table sur ses pieds, un siège avec son dossier, un lit avec
   * sa tête — et les objets posés sur un dessus.
   */
  private buildFurniture(part: PlanPart, base: number): void {
    const input = this.input!;
    const display = input.display[part.id] ?? "normal";
    if (display === "hidden") return;
    const selected = input.selectedId === part.id;
    const dim = input.view !== "plan";
    const g = new THREE.Group();
    g.position.copy(v(part.x + part.w / 2, part.y + part.d / 2, base));
    g.rotation.y = -(part.rotation * Math.PI) / 180;
    const wood = this.material(COLORS.wood, display, dim, selected);
    const dark = this.material("#8A6A4A", display, dim, selected);
    const style = part.furnitureStyle ?? "bookcase";
    const fronts = input.fronts?.[part.id] ?? [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material | THREE.Material[]) => {
      const m = this.mesh(new THREE.BoxGeometry(w, h, d), material as THREE.Material, true, selected, display);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    const { w, h, d } = part;
    if (style === "bookcase" || style === "cabinet") {
      const front = this.material("#FFFFFF", display, dim, selected);
      const texture = style === "cabinet" ? cabinetTexture(part, Math.max(1, fronts.length)) : furnitureTexture(part, fronts);
      if (texture) front.map = texture;
      add(w, h, d, 0, h / 2, 0, [wood, wood, wood, wood, front, wood]);
    } else if (style === "table") {
      const top = Math.min(0.05, h * 0.1);
      add(w, top, d, 0, h - top / 2, 0, wood);
      const leg = Math.min(0.07, w / 8, d / 8);
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const)
        add(leg, h - top, leg, sx * (w / 2 - leg), (h - top) / 2, sz * (d / 2 - leg), dark);
    } else if (style === "seat") {
      const seat = h * 0.5;
      add(w, seat, d, 0, seat / 2, 0, this.material("#9C8F7E", display, dim, selected));
      add(w, h - seat, Math.min(0.15, d / 4), 0, seat + (h - seat) / 2, -d / 2 + Math.min(0.15, d / 4) / 2, dark);
    } else if (style === "bed") {
      const frame = Math.max(0.15, h * 0.6);
      add(w, frame, d, 0, frame / 2, 0, wood);
      add(
        w * 0.96,
        Math.max(0.05, h - frame),
        d * 0.92,
        0,
        frame + Math.max(0.05, h - frame) / 2,
        d * 0.03,
        this.material("#F3EEE2", display, dim, selected),
      );
      add(w, Math.max(h + 0.4, 0.9), 0.06, 0, Math.max(h + 0.4, 0.9) / 2, -d / 2 + 0.03, dark);
    } else {
      add(w, h, d, 0, h / 2, 0, wood);
    }
    // Ce qui est posé sur un dessus : un bloc par objet (un livre : un trait), de gauche à droite.
    if (FURNITURE_STYLES[style].surface) {
      const spines = fronts.flatMap((f) => f.spines);
      let x = -w / 2 + 0.02;
      for (const [i, spine] of spines.entries()) {
        const sw = Math.max(0.01, spine.mm / 1000);
        if (x + sw > w / 2) break;
        const sh = spine.object ? Math.max(0.03, (spine.ratio ?? 0.4) * 0.6) : 0.22;
        const color = spine.object ? "#B9B2A6" : (spine.color ?? fallbackSpineColor(String(i)));
        add(sw, sh, Math.min(d * 0.6, 0.3), x + sw / 2, h + sh / 2, 0, this.material(color, display, dim, selected));
        x += sw + 0.01;
      }
    }
    g.traverse((o) => (o.userData.partId = part.id));
    this.world.add(g);
    this.partGroups.set(part.id, g);
  }

  private buildLine(line: PlanLine, dim: boolean): void {
    const kind = LINE_KINDS[line.kind];
    const radius = line.kind === "rigole" ? 0.14 : dim ? 0.16 : 0.1;
    const lift = line.kind === "rigole" && !dim ? 0.03 : 0.2;
    const pts = line.points.map(([x, y]) => v(x, y, this.groundAt(x, y) + lift));
    const material = new THREE.MeshStandardMaterial({ color: kind.color });
    // Les sortes « en tirets » (eaux usées, réseau public…) sont coupées en tronçons, comme sur la légende.
    const dash = kind.dash ? Math.max(0.4, kind.dash[0]! / 5) : null;
    const pieces: THREE.Vector3[][] = [];
    if (!dash) pieces.push(pts);
    else {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        const len = a.distanceTo(b);
        for (let t = 0; t < len; t += dash * 2) {
          pieces.push([a.clone().lerp(b, t / len), a.clone().lerp(b, Math.min(1, (t + dash) / len))]);
        }
      }
    }
    for (const piece of pieces) {
      if (piece.length < 2) continue;
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < piece.length; i++) path.add(new THREE.LineCurve3(piece[i - 1]!, piece[i]!));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(2, piece.length * 4), radius, 6, false), material);
      tube.userData.lineId = line.id;
      this.world.add(tube);
    }
  }

  private buildNodes(network: Network): void {
    const input = this.input!;
    const byPart = new Map<string, { produce: number; consume: number; store: number }>();
    for (const f of input.flows) {
      if (f.network !== network) continue;
      const part = input.parts.find((p) => p.id === f.partId);
      const id = part?.parentId ?? f.partId;
      const cur = byPart.get(id) ?? { produce: 0, consume: 0, store: 0 };
      cur[f.direction] += f.direction === "store" ? (f.capacity ?? 0) : f.perDay;
      byPart.set(id, cur);
    }
    for (const [id, sums] of byPart) {
      const part = input.parts.find((p) => p.id === id);
      if (!part || (input.display[id] ?? "normal") === "hidden") continue;
      const color = sums.produce > sums.consume ? "#D97706" : sums.store > 0 && sums.consume === 0 ? "#7C3AED" : ACCENT;
      const node = new THREE.Mesh(
        new THREE.SphereGeometry(0.7, 16, 12),
        new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.25) }),
      );
      const cx = part.x + part.w / 2;
      const cy = part.y + part.d / 2;
      node.position.copy(v(cx, cy, this.groundAt(cx, cy) + part.h + 0.9));
      node.userData.partId = id;
      this.world.add(node);
    }
  }

  private addLabel(text: string, at: THREE.Vector3, partId: string): void {
    const el = document.createElement("span");
    el.className = "plan-label";
    if (this.input?.selectedId === partId) el.dataset.selected = "";
    el.textContent = text;
    this.labelLayer.appendChild(el);
    this.labels.push({ el, at });
  }

  private drawPreview(): void {
    clear(this.preview);
    if (this.tool === "place" && this.placing && this.hover) {
      const { w, d, h } = this.placing;
      const [x, y] = this.hover;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.35 }),
      );
      m.position.copy(v(x + w / 2, y + d / 2, this.groundAt(x + w / 2, y + d / 2) + h / 2));
      m.rotation.y = -(this.placing.rotation * Math.PI) / 180;
      this.preview.add(m);
    }
    if (this.tool === "line" && this.drawing) {
      const pts = [...this.drawing, ...(this.hover ? [this.hover] : [])].map(([x, y]) => v(x, y, this.groundAt(x, y) + 0.25));
      if (pts.length >= 2) {
        this.preview.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: ACCENT })));
      }
      for (const p of pts) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), new THREE.MeshBasicMaterial({ color: ACCENT }));
        dot.position.copy(p);
        this.preview.add(dot);
      }
    }
  }

  // ── Rendu ───────────────────────────────────────────────────────────

  private resize(): void {
    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 500;
    this.renderer.setSize(width, height, false);
    this.look.setSize(width, height);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render(): void {
    this.look.render(this.moving);
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    for (const { el, at } of this.labels) {
      const p = at.clone().project(this.camera);
      const visible = p.z < 1 && p.x > -1.1 && p.x < 1.1 && p.y > -1.1 && p.y < 1.1;
      el.style.display = visible ? "" : "none";
      if (visible) el.style.transform = `translate(-50%, -100%) translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px)`;
    }
  }

  // ── Souris et doigt ─────────────────────────────────────────────────

  private pick(event: PointerEvent | MouseEvent): { partId: string | null; ground: Point | null } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.children, true);
    let partId: string | null = null;
    let ground: Point | null = null;
    for (const hit of hits) {
      if (!partId && hit.object.userData.partId && !(hit.object instanceof THREE.LineSegments))
        partId = hit.object.userData.partId as string;
      if (!ground && hit.object.userData.ground) ground = [hit.point.x, hit.point.z];
      if (partId && ground) break;
    }
    if (!ground) {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const p = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(plane, p)) ground = [p.x, p.z];
    }
    return { partId, ground };
  }

  private snap(p: Point): Point {
    return [Math.round(p[0] * 2) / 2, Math.round(p[1] * 2) / 2];
  }

  private onPointerDown = (event: PointerEvent): void => {
    const hit = this.pick(event);
    this.down = { x: event.clientX, y: event.clientY, ...hit };
    if (this.tool === "relief" && hit.ground) {
      this.brushing = true;
      this.controls.enabled = false;
      this.handlers.onBrush(hit.ground);
    }
    if (this.tool === "move" && hit.partId && hit.partId === this.input?.selectedId && hit.ground) {
      const group = this.partGroups.get(hit.partId);
      const part = this.input.parts.find((p) => p.id === hit.partId);
      if (group && part && !part.parentId) {
        this.controls.enabled = false;
        this.dragging = { partId: hit.partId, group, start: hit.ground, origin: [part.x, part.y] };
      }
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.tool === "select" && !this.brushing && !this.dragging) return;
    const { ground } = this.pick(event);
    if (!ground) return;
    if (this.brushing) {
      this.handlers.onBrush(ground);
      return;
    }
    if (this.dragging) {
      const part = this.input!.parts.find((p) => p.id === this.dragging!.partId)!;
      const [dx, dy] = this.snap([ground[0] - this.dragging.start[0], ground[1] - this.dragging.start[1]]);
      const cx = this.dragging.origin[0] + dx + part.w / 2;
      const cy = this.dragging.origin[1] + dy + part.d / 2;
      this.dragging.group.position.copy(v(cx, cy, this.groundAt(cx, cy)));
      this.render();
      return;
    }
    this.hover = this.snap(ground);
    this.drawPreview();
    this.render();
  };

  private onPointerUp = (event: PointerEvent): void => {
    const start = this.down;
    this.down = null;
    if (this.brushing) {
      this.brushing = false;
      this.controls.enabled = true;
      this.handlers.onBrushEnd();
      return;
    }
    if (this.dragging) {
      const drag = this.dragging;
      this.dragging = null;
      this.controls.enabled = true;
      const { ground } = this.pick(event);
      if (ground) {
        const [dx, dy] = this.snap([ground[0] - drag.start[0], ground[1] - drag.start[1]]);
        if (dx || dy) this.handlers.onMove(drag.partId, drag.origin[0] + dx, drag.origin[1] + dy);
      }
      return;
    }
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    if (this.tool === "place" || this.tool === "line") {
      if (start.ground) this.handlers.onGroundClick(this.snap(start.ground));
      return;
    }
    this.handlers.onSelect(start.partId);
  };

  private onDoubleClick = (): void => {
    if (this.tool === "line") this.handlers.onFinishLine();
  };
}

function clear(group: THREE.Object3D): void {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      const list = Array.isArray(material) ? material : material ? [material] : [];
      for (const m of list) {
        const map = (m as THREE.MeshStandardMaterial).map;
        if (map && !map.userData.shared) map.dispose();
        m.dispose();
      }
    });
  }
}

/** Face avant d'une commode (lot 12B) : des tiroirs, une poignée chacun ; ce qu'elle range ne se voit pas. */
function cabinetTexture(part: Pick<PlanPart, "w" | "h">, drawers: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const width = 256;
  const height = Math.max(64, Math.min(1024, Math.round((width * part.h) / Math.max(0.2, part.w))));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#B08D62";
  ctx.fillRect(0, 0, width, height);
  const rows = Math.min(6, Math.max(2, drawers));
  const gap = 6;
  const dh = (height - gap * (rows + 1)) / rows;
  for (let r = 0; r < rows; r++) {
    const y = gap + r * (dh + gap);
    ctx.fillStyle = "#9C7A52";
    ctx.fillRect(gap, y, width - gap * 2, dh);
    ctx.fillStyle = "#4A3828";
    ctx.fillRect(width / 2 - 14, y + dh / 2 - 3, 28, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Face avant d'un meuble, dessinée dans un canevas : planches, montants, et un
 * trait par livre (sa couleur, sa largeur à l'échelle de l'étagère).
 */
function furnitureTexture(
  part: Pick<PlanPart, "w" | "h">,
  shelves: { col: number; row: number; spines: FrontSpine[] }[],
): THREE.CanvasTexture | null {
  if (typeof document === "undefined" || !shelves.length) return null;
  const columns = Math.max(...shelves.map((s) => s.col)) + 1;
  const rows = Math.max(...shelves.map((s) => s.row)) + 1;
  const width = 256;
  const height = Math.max(64, Math.min(1024, Math.round((width * part.h) / Math.max(0.2, part.w))));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const board = Math.max(2, Math.round((width * 0.02) / Math.max(0.2, part.w)));
  ctx.fillStyle = "#B08D62";
  ctx.fillRect(0, 0, width, height);
  const cellW = (width - board * (columns + 1)) / columns;
  const cellH = (height - board * (rows + 1)) / rows;
  for (const s of shelves) {
    const x0 = board + s.col * (cellW + board);
    const y0 = board + s.row * (cellH + board);
    ctx.fillStyle = "#5E4A36";
    ctx.fillRect(x0, y0, cellW, cellH);
    // Largeur de la case en mm ≈ largeur du meuble / colonnes.
    const scale = cellW / ((part.w * 1000) / columns);
    let x = x0;
    s.spines.forEach((spine, i) => {
      const w = Math.max(1, spine.mm * scale);
      if (x + w > x0 + cellW) return;
      // Un objet : un bloc clair à sa hauteur ; un livre : un dos à sa couleur.
      ctx.fillStyle = spine.object ? "#D8D2C4" : (spine.color ?? fallbackSpineColor(String(i)));
      const h = spine.object ? cellH * Math.max(0.15, spine.ratio ?? 0.5) : cellH * (0.7 + ((i * 37) % 20) / 100);
      ctx.fillRect(x, y0 + cellH - h, w - 0.5, h);
      x += w;
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
