import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { BOARD_CM, fallbackSpineColor } from "@/domains/inventory/library-format";

/**
 * Un meuble vu de près, en 3D (lot 12, ADR 0039) : ses étagères et le dos de
 * chaque livre — couleur tirée de la couverture, épaisseur d'après les pages,
 * hauteur d'après la reliure, titre écrit sur le dos. Un clic choisit un
 * livre ; le glisser sur une autre étagère (ou entre deux livres) le déplace.
 *
 * Module impératif chargé à part (import dynamique) : il dessine ce qu'on lui
 * donne et remonte les gestes ; l'état vit dans le composant React.
 * Unités : mètres ; x vers la droite, y vers le haut, z vers soi.
 */
export type SceneBook = { id: string; title: string; thicknessMm: number; heightCm: number; color: string | null };
export type SceneShelf = { id: string; col: number; row: number; widthCm: number; heightCm: number; depthCm: number; books: SceneBook[] };
export type ShelfSceneInput = { furniture: { w: number; h: number; d: number }; shelves: SceneShelf[]; selectedId: string | null };
export type ShelfSceneHandlers = {
  onSelect: (bookId: string | null) => void;
  onMove: (bookId: string, shelfId: string, position: number) => void;
};

const WOOD = "#B08D62";
const INSIDE = "#6B5440";
const ACCENT = "#1D4ED8";
const BOARD = BOARD_CM / 100;

export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Texte clair sur un dos sombre, sombre sur un dos clair. */
function inkFor(color: string): string {
  const c = new THREE.Color(color);
  const luminance = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return luminance > 0.5 ? "#1F2937" : "#F8FAFC";
}

/** Le dos d'un livre : sa couleur et son titre écrit de haut en bas. */
function spineTexture(book: SceneBook, color: string): THREE.CanvasTexture {
  const width = 48;
  const height = Math.min(768, Math.max(96, Math.round((width * book.heightCm * 10) / Math.max(2, book.thicknessMm))));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.fillRect(0, height * 0.08, width, 2);
  ctx.fillRect(0, height * 0.92, width, 2);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = inkFor(color);
  ctx.font = `600 ${Math.round(width * 0.42)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const max = height * 0.8;
  let title = book.title;
  while (title.length > 3 && ctx.measureText(title).width > max) title = `${title.slice(0, -2)}…`;
  ctx.fillText(title, 0, 0);
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Cell = { shelf: SceneShelf; x0: number; x1: number; y0: number; y1: number };

export class ShelfScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private world = new THREE.Group();
  private books = new Map<string, THREE.Mesh>();
  private cells: Cell[] = [];
  private input: ShelfSceneInput | null = null;
  private raycaster = new THREE.Raycaster();
  private observer: ResizeObserver;
  private frame = 0;
  private drag: { id: string; start: { x: number; y: number }; moved: boolean; origin: THREE.Vector3 } | null = null;

  constructor(
    private container: HTMLElement,
    private handlers: ShelfSceneHandlers,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    // On regarde le meuble de face : un peu de côté, jamais de derrière.
    this.controls.minAzimuthAngle = -0.7;
    this.controls.maxAzimuthAngle = 0.7;
    this.controls.minPolarAngle = 0.9;
    this.controls.maxPolarAngle = 2.1;
    this.scene.add(new THREE.HemisphereLight("#FFFFFF", "#C9C2B6", 1.6));
    const sun = new THREE.DirectionalLight("#FFFFFF", 1.4);
    sun.position.set(1.5, 3, 4);
    this.scene.add(sun);
    this.scene.add(this.world);
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerup", this.onPointerUp);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    clear(this.world);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  update(input: ShelfSceneInput): void {
    const first = this.input === null;
    this.input = input;
    this.build();
    if (first) this.frameAll();
  }

  frameAll(): void {
    const f = this.input?.furniture;
    if (!f) return;
    const size = Math.max(f.w, f.h);
    this.controls.target.set(0, f.h / 2, 0);
    this.camera.position.set(0, f.h / 2, size * 2.2 + f.d);
    this.controls.update();
  }

  zoom(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor);
    this.camera.position.copy(this.controls.target.clone().add(offset));
  }

  private resize(): void {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 520;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private build(): void {
    const input = this.input!;
    clear(this.world);
    this.books.clear();
    this.cells = [];
    const { w, h, d } = input.furniture;
    const wood = new THREE.MeshLambertMaterial({ color: WOOD });
    const inside = new THREE.MeshLambertMaterial({ color: INSIDE });
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(x, y, z);
      this.world.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(w, h, BOARD), inside, 0, h / 2, -d / 2 + BOARD / 2);
    const columns = Math.max(1, ...input.shelves.map((s) => s.col + 1));
    const rows = Math.max(1, ...input.shelves.map((s) => s.row + 1));
    const cellW = (w - BOARD * (columns + 1)) / columns;
    const cellH = (h - BOARD * (rows + 1)) / rows;
    for (let c = 0; c <= columns; c++) add(new THREE.BoxGeometry(BOARD, h, d), wood, -w / 2 + BOARD / 2 + c * (cellW + BOARD), h / 2, 0);
    for (let r = 0; r <= rows; r++) add(new THREE.BoxGeometry(w, BOARD, d), wood, 0, h - BOARD / 2 - r * (cellH + BOARD), 0);

    for (const shelf of input.shelves) {
      const x0 = -w / 2 + BOARD + shelf.col * (cellW + BOARD);
      const y1 = h - BOARD - shelf.row * (cellH + BOARD);
      const y0 = y1 - cellH;
      this.cells.push({ shelf, x0, x1: x0 + cellW, y0, y1 });
      let x = x0;
      for (const [i, book] of shelf.books.entries()) {
        const t = Math.max(0.002, book.thicknessMm / 1000);
        const bh = Math.min(book.heightCm / 100, cellH * 1.4);
        const bd = Math.min(d - BOARD * 2, Math.max(0.1, bh * 0.68));
        const color = book.color ?? fallbackSpineColor(book.title + i);
        const side = new THREE.MeshLambertMaterial({ color });
        const pages = new THREE.MeshLambertMaterial({ color: "#F3EEE2" });
        const spine = new THREE.MeshLambertMaterial({ map: spineTexture(book, color) });
        const selected = input.selectedId === book.id;
        if (selected) for (const m of [side, spine]) m.emissive = new THREE.Color(ACCENT).multiplyScalar(0.25);
        // Faces : +x, -x, haut, bas, devant (le dos du livre), derrière.
        const mesh = add(
          new THREE.BoxGeometry(t, bh, bd),
          [side, side, pages, pages, spine, side] as unknown as THREE.Material,
          x + t / 2,
          y0 + bh / 2,
          d / 2 - BOARD - bd / 2 + (selected ? 0.04 : 0),
        );
        mesh.userData.bookId = book.id;
        this.books.set(book.id, mesh);
        x += t;
      }
    }
  }

  private pointer(event: PointerEvent): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  }

  /** Point visé sur le plan du devant du meuble. */
  private onFront(event: PointerEvent): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer(event), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(this.input?.furniture.d ?? 0.3) / 2);
    return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.raycaster.setFromCamera(this.pointer(event), this.camera);
    const hit = this.raycaster.intersectObjects([...this.books.values()], false)[0];
    const id = hit?.object.userData.bookId as string | undefined;
    if (!id) {
      this.drag = null;
      return;
    }
    this.drag = { id, start: { x: event.clientX, y: event.clientY }, moved: false, origin: hit!.object.position.clone() };
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.drag) return;
    if (!this.drag.moved && Math.hypot(event.clientX - this.drag.start.x, event.clientY - this.drag.start.y) < 5) return;
    this.drag.moved = true;
    const p = this.onFront(event);
    const mesh = this.books.get(this.drag.id);
    if (p && mesh) mesh.position.set(p.x, p.y, this.drag.origin.z + 0.08);
  };

  private onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;
    this.drag = null;
    this.controls.enabled = true;
    if (this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId);
    if (!drag) {
      // Un clic dans le vide (sans tourner la vue) désélectionne.
      return;
    }
    if (!drag.moved) {
      this.handlers.onSelect(drag.id);
      return;
    }
    const p = this.onFront(event);
    const cell = p ? this.cells.find((c) => p.x >= c.x0 && p.x <= c.x1 && p.y >= c.y0 - 0.03 && p.y <= c.y1 + 0.03) : undefined;
    if (!p || !cell) {
      this.build();
      return;
    }
    // Le rang : nombre de livres de l'étagère dont le milieu est à gauche du point lâché.
    const position = cell.shelf.books.filter((b) => b.id !== drag.id && (this.books.get(b.id)?.position.x ?? Infinity) < p.x).length;
    this.handlers.onMove(drag.id, cell.shelf.id, position);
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
        (m as THREE.MeshLambertMaterial).map?.dispose();
        m.dispose();
      }
    });
  }
}
