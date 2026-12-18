import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js";

/*
 * My Free Form — Three.js ambience layer.
 * Decorative only: it never intercepts pointer events or changes canvas state.
 */
(() => {
  const viewport = document.getElementById("canvasViewport");
  if (!viewport || viewport.querySelector("#threeVisualsCanvas")) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const smallScreen = window.matchMedia("(max-width: 720px)").matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !smallScreen,
      powerPreference: "low-power",
      preserveDrawingBuffer: false
    });
  } catch (error) {
    console.info("My Free Form 3D ambience is unavailable in this browser.", error);
    return;
  }

  renderer.domElement.id = "threeVisualsCanvas";
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.style.pointerEvents = "none";
  viewport.insertBefore(renderer.domElement, viewport.firstChild);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen ? 1 : 1.35));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-6, 6, 4.5, -4.5, 0.1, 60);
  camera.position.set(0, 0, 20);

  scene.add(new THREE.AmbientLight(0xffffff, 1.35));

  const keyLight = new THREE.PointLight(0xb6aaff, 28, 22);
  keyLight.position.set(-4.5, 4, 8);
  scene.add(keyLight);

  const pinkLight = new THREE.PointLight(0xffb9d6, 20, 20);
  pinkLight.position.set(5, -3, 7);
  scene.add(pinkLight);

  const tealLight = new THREE.PointLight(0x8ee8d1, 14, 15);
  tealLight.position.set(-2, -5, 5);
  scene.add(tealLight);

  const decorative = new THREE.Group();
  scene.add(decorative);

  const makePhysical = (color, opacity, roughness = 0.26, metalness = 0.12) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness,
      transparent: true,
      opacity,
      clearcoat: 1,
      clearcoatRoughness: 0.16,
      side: THREE.DoubleSide
    });

  const lavenderGlass = makePhysical(0x9b8cff, 0.34, 0.2, 0.18);
  const pinkGlass = makePhysical(0xf4a8cb, 0.3, 0.22, 0.1);
  const mintGlass = makePhysical(0x8bdcc9, 0.28, 0.2, 0.12);
  const softWhite = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55
  });

  function addMesh(geometry, material, position, rotation, scale) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position[0], position[1], position[2] || 0);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.scale.setScalar(scale);
    decorative.add(mesh);
    return mesh;
  }

  const torusKnot = addMesh(
    new THREE.TorusKnotGeometry(0.62, 0.12, 100, 14, 2, 3),
    lavenderGlass,
    [-4.15, 2.55, -0.2],
    [0.35, 0.2, -0.28],
    0.88
  );

  const glassOrb = addMesh(
    new THREE.IcosahedronGeometry(0.78, 2),
    pinkGlass,
    [4.25, -2.75, -0.5],
    [0.2, 0.1, 0],
    1
  );

  const orbWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.91, 1)),
    new THREE.LineBasicMaterial({ color: 0xe8b8d4, transparent: true, opacity: 0.3 })
  );
  orbWire.position.copy(glassOrb.position);
  orbWire.rotation.copy(glassOrb.rotation);
  decorative.add(orbWire);

  const mintRing = addMesh(
    new THREE.TorusGeometry(0.82, 0.055, 14, 100),
    mintGlass,
    [-4.35, -2.4, -0.7],
    [1.05, 0.45, 0.3],
    0.92
  );

  const smallCrystal = addMesh(
    new THREE.OctahedronGeometry(0.43, 1),
    makePhysical(0xb9b0ff, 0.4, 0.18, 0.22),
    [4.35, 2.65, -0.35],
    [0.35, 0.4, 0.1],
    0.82
  );

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.12, 0.012, 8, 120),
    new THREE.MeshBasicMaterial({ color: 0xcac2ff, transparent: true, opacity: 0.38 })
  );
  halo.position.copy(glassOrb.position);
  halo.rotation.set(1.12, 0.3, -0.45);
  decorative.add(halo);

  const beadGeometry = new THREE.SphereGeometry(0.035, 8, 8);
  const beadColors = [0x9c8cf4, 0xefacd0, 0x8bdcc9, 0xffffff];
  const beads = [];
  for (let i = 0; i < (smallScreen ? 20 : 42); i++) {
    const material = new THREE.MeshBasicMaterial({
      color: beadColors[i % beadColors.length],
      transparent: true,
      opacity: 0.38 + (i % 4) * 0.1
    });
    const bead = new THREE.Mesh(beadGeometry, material);
    const angle = (i / (smallScreen ? 20 : 42)) * Math.PI * 2;
    const radiusX = 3.6 + (i % 5) * 0.38;
    const radiusY = 2.5 + (i % 4) * 0.35;
    bead.position.set(Math.cos(angle) * radiusX, Math.sin(angle) * radiusY, -1.5 - (i % 4) * 0.15);
    bead.userData = { angle, radiusX, radiusY, speed: 0.04 + (i % 5) * 0.008 };
    decorative.add(bead);
    beads.push(bead);
  }

  const width = () => Math.max(1, viewport.clientWidth);
  const height = () => Math.max(1, viewport.clientHeight);

  function resize() {
    const w = width();
    const h = height();
    const aspect = w / h;
    const frustumHeight = 9.5;
    camera.left = -frustumHeight * aspect / 2;
    camera.right = frustumHeight * aspect / 2;
    camera.top = frustumHeight / 2;
    camera.bottom = -frustumHeight / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);

    const halfWidth = camera.right;
    const halfHeight = camera.top;
    const edgeX = Math.min(halfWidth * 0.76, halfWidth - 0.8);
    const edgeY = Math.min(halfHeight * 0.69, halfHeight - 0.75);

    torusKnot.position.set(-edgeX, edgeY, -0.2);
    mintRing.position.set(-edgeX * 0.98, -edgeY * 0.93, -0.7);
    glassOrb.position.set(edgeX * 0.98, -edgeY * 0.96, -0.5);
    orbWire.position.copy(glassOrb.position);
    halo.position.copy(glassOrb.position);
    smallCrystal.position.set(edgeX * 0.98, edgeY * 0.96, -0.35);
  }

  const pointer = { x: 0, y: 0 };
  function onPointerMove(event) {
    const rect = viewport.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    pointer.y = ((event.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
  }
  viewport.addEventListener("pointermove", onPointerMove, { passive: true });

  let frame = 0;
  let lastFrame = 0;
  let isVisible = !document.hidden;
  function render(time = 0) {
    if (!renderer || !isVisible) return;
    if (time - lastFrame < 30) {
      frame = requestAnimationFrame(render);
      return;
    }
    lastFrame = time;

    if (!reduceMotion) {
      const t = time * 0.00022;
      torusKnot.rotation.x = 0.35 + Math.sin(t * 1.1) * 0.18;
      torusKnot.rotation.y += 0.0015;
      torusKnot.rotation.z = -0.28 + Math.sin(t) * 0.1;

      glassOrb.rotation.x += 0.0012;
      glassOrb.rotation.y += 0.0017;
      orbWire.rotation.copy(glassOrb.rotation);
      halo.rotation.z = -0.45 + Math.sin(t * 0.8) * 0.1;
      mintRing.rotation.z += 0.0011;
      smallCrystal.rotation.x += 0.0017;
      smallCrystal.rotation.y += 0.0013;

      beads.forEach(bead => {
        const data = bead.userData;
        const angle = data.angle + t * data.speed * 8;
        bead.position.x = Math.cos(angle) * data.radiusX;
        bead.position.y = Math.sin(angle) * data.radiusY;
      });

      decorative.rotation.y += (pointer.x * 0.035 - decorative.rotation.y) * 0.018;
      decorative.rotation.x += (-pointer.y * 0.025 - decorative.rotation.x) * 0.018;
    }

    renderer.render(scene, camera);
    if (!reduceMotion) frame = requestAnimationFrame(render);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  document.addEventListener("visibilitychange", () => {
    isVisible = !document.hidden;
    cancelAnimationFrame(frame);
    if (isVisible) {
      lastFrame = 0;
      render();
    }
  });

  resize();
  render();

  window.addEventListener("pagehide", () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    viewport.removeEventListener("pointermove", onPointerMove);
    renderer.dispose();
    scene.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material.dispose();
      }
    });
  }, { once: true });
})();
