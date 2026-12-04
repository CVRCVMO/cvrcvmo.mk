// Perchero 3D · Hustler's Ambition · versión PRO (estudio de moda)
// Una sola escena de three.js: el perchero negro, las prendas colgadas (fotos recortadas
// con volumen), la vista de producto que gira (con zoom) y el carrito.
// Cambios contra la versión actual: estudio con ciclorama y softboxes (reflejos controlados),
// luz lateral y de contorno, sombras de contacto, tejido por tipo de tela, pintura en polvo del
// perchero, carga en dos pasos, calidad que se ajusta sola y vista sin 3D si no hay WebGL.
// ?video  → modo de render cuadro por cuadro (lo usa tools/render-perchero.cjs para hacer el MP4).
// ?sin3d  → fuerza la vista sin 3D (para probarla).
// ?ligero → fuerza el modo de celular sencillo (menos luces, sombras y polvo).
import * as THREE from 'three';
import {RoomEnvironment} from './vendor/RoomEnvironment.js';

const VIDEO = new URLSearchParams(location.search).has('video');
// En la versión de un solo archivo (para mandar por mensaje) las imágenes vienen incrustadas
const asset = (p) => (window.__ASSETS && window.__ASSETS[p]) || p;
const REDUCE = !VIDEO && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = !VIDEO && matchMedia('(hover: hover) and (pointer: fine)').matches;
if (VIDEO) document.documentElement.classList.add('video');

// ---------------------------------------------------------------- datos
import {CATALOGO, MUSICA, LINEA, ESPALDA_FOTO} from './datos.js';
const ALTO = {playera: 0.7, sudadera: 0.7, hoodie: 0.86}; // metros
const GROSOR = {playera: 0.024, sudadera: 0.03, hoodie: 0.04};
const HERO = '2pac'; // la prenda que se abre en el video

const RAIL_Y = 1.5;
const RACK_L = 2.0;
const SP = 0.138; // separación entre ganchos
const NECK = 0.112; // del tubo al cuello de la prenda

// ---------------------------------------------------------------- utilidades
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const damp = (a, b, l, dt) => b + (a - b) * Math.exp(-l * dt);
const smooth = (a, b, x) => {
	const t = clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};
class Spring {
	constructor(v, k = 70, c = 11) {
		this.v = v;
		this.t = v;
		this.vel = 0;
		this.k = k;
		this.c = c;
	}
	step(dt) {
		const n = Math.max(1, Math.ceil(dt / 0.004));
		const h = dt / n;
		for (let i = 0; i < n; i++) {
			this.vel += (this.k * (this.t - this.v) - this.c * this.vel) * h;
			this.v += this.vel * h;
		}
	}
}

// ---------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const ui = {
	label: $('label'), panel: $('panel'), back: $('backBtn'), drawer: $('drawer'), hint: $('hint'),
	badge: $('badge'), cartBtn: $('cartBtn'), tabs: $('tabs'), top: document.querySelector('.top'),
	fly: $('fly'), touch: $('touch'), ripple: $('ripple'), outro: $('outro'), intro: $('intro'), loader: $('loader'), bar: $('bar'),
	sizes: [...$('sizes').children], add: $('addBtn'), items: $('items'), total: $('total'),
	sound: $('soundBtn'), hideBtn: $('hideBtn'), showBtn: $('showBtn'),
	zoomBtn: $('zoomBtn'), zhint: $('zhint'), backNote: $('backNote'),
	pName: $('pName'), pLine: $('pLine'), pPrice: $('pPrice'), pSizeTxt: $('pSizeTxt'), pKicker: $('pKicker'),
};
ui.hint.textContent = FINE ? 'Pasa el mouse por el perchero · clic para verla' : 'Desliza el dedo por el perchero · toca una prenda';
ui.zhint.textContent = FINE ? 'Doble clic o rueda del mouse para acercar' : 'Doble toque o pellizca para acercar';

// ---------------------------------------------------------------- render
// Sin WebGL 2 (o con ?sin3d) se muestra la tienda en 2D con las mismas prendas, tallas y carrito.
const SIN3D = new URLSearchParams(location.search).has('sin3d');
function webgl2() {
	try {
		const c = document.createElement('canvas');
		return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
	} catch (e) {
		return false;
	}
}
async function fallback(why) {
	console.warn('Perchero sin 3D:', why);
	canvas.style.display = 'none';
	const {start} = await import('./respaldo.js');
	start();
	await new Promise(() => {}); // el resto del 3D no corre (sin lanzar error)
}
if (SIN3D || !webgl2()) await fallback(SIN3D ? 'pedido con ?sin3d' : 'el navegador no tiene WebGL 2');

// Gama del equipo: los celulares sencillos usan sombras más chicas, menos polvo y menos resolución.
// Además la resolución se ajusta sola según cuánto tarda cada cuadro (ver adaptQuality).
const MOBILE = matchMedia('(pointer: coarse)').matches;
const LOW = new URLSearchParams(location.search).has('ligero') || (!VIDEO && ((navigator.deviceMemory || 8) <= 3 || (navigator.hardwareConcurrency || 8) <= 3 || (MOBILE && Math.min(screen.width, screen.height) < 380)));
const DPR_MAX = VIDEO ? 2 : Math.min(devicePixelRatio || 1, LOW ? 1.5 : MOBILE ? 2 : 1.75);
let renderer;
try {
	renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: VIDEO, powerPreference: 'high-performance'});
} catch (e) {
	await fallback('no se pudo abrir WebGL: ' + e.message);
}
let dpr = DPR_MAX;
renderer.setPixelRatio(dpr);
// Neutral (Khronos PBR Neutral): respeta el color real de la prenda; el blanco no se quema ni se pinta de gris
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// si el celular pierde el contexto de WebGL (poca memoria) se pasa a la vista sin 3D
canvas.addEventListener('webglcontextlost', (e) => {
	e.preventDefault();
	setTimeout(() => {
		if (renderer.getContext().isContextLost()) fallback('se perdió el contexto de WebGL').catch(() => {});
	}, 2500);
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070707);
scene.fog = new THREE.Fog(0x070707, 6.5, 16);
const pmrem = new THREE.PMREMGenerator(renderer);

// Entorno de estudio para los reflejos: cuarto oscuro con softboxes. Es lo que se ve reflejado en
// el perchero y en los ganchos (franjas suaves de luz, no un cuarto gris).
function studioEnvironment() {
	const env = new THREE.Scene();
	const room = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 14), new THREE.MeshBasicMaterial({color: 0x0b0b0c, side: THREE.BackSide}));
	room.position.y = 3;
	env.add(room);
	const panel = (w, h, power, x, y, z, color = 0xffffff) => {
		const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide}));
		m.position.set(x, y, z);
		m.lookAt(0, 1.1, 0);
		env.add(m);
		return m;
	};
	panel(2.6, 1.7, 9, 1.6, 4.6, 3.2, 0xfff4e8); // softbox principal (arriba al frente)
	panel(0.5, 3.4, 7, -4.2, 2.2, -1.6, 0xf2f4ff); // tira de contorno izquierda
	panel(0.5, 3.4, 6, 4.4, 2.2, -1.4, 0xf2f4ff); // tira de contorno derecha
	panel(3.2, 0.9, 2.2, -2.6, 2.6, 3.6); // relleno suave
	panel(6, 3, 1.4, 0, 1.4, 5.2, 0xfff8f0); // rebote grande al frente (como el reflector blanco del fotógrafo)
	panel(3, 2.4, 1.8, -4.4, 1.7, 2.6, 0xfff8f0); // relleno lateral izquierdo
	panel(3, 2.4, 1.2, 4.4, 1.7, 2.6, 0xfff8f0); // relleno lateral derecho
	panel(6, 6, 0.35, 0, 7.5, 0); // techo
	const tex = pmrem.fromScene(env, 0.02).texture;
	env.traverse((o) => o.geometry && o.geometry.dispose());
	return tex;
}
scene.environment = studioEnvironment();
scene.environmentIntensity = 0.8;

const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
scene.add(cam);

// ---------------------------------------------------------------- luces
// Esquema de estudio de moda: principal suave arriba al frente, lateral rasante que saca la
// textura de la tela, dos de contorno atrás que separan las prendas del fondo y una al fondo.
const hemi = new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 0.32);
scene.add(hemi);
const key = new THREE.SpotLight(0xfff6ee, 95, 0, 0.5, 0.9, 2);
key.position.set(0.55, 4.7, 2.3);
key.target.position.set(0, 0.75, 0);
key.castShadow = true;
key.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
key.shadow.camera.near = 1.5;
key.shadow.camera.far = 9;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
key.shadow.radius = 5;
scene.add(key, key.target);
const side = new THREE.SpotLight(0xffe6cc, 16, 0, 0.42, 1, 2); // lateral (saca la textura sin arrugar de más)
side.position.set(3.4, 1.9, 1.6);
side.target.position.set(0, 1.0, 0);
if (!LOW) scene.add(side, side.target); // en celulares sencillos cada luz cuesta: solo las esenciales
const rim = new THREE.SpotLight(0xeef1ff, 85, 0, 0.62, 0.9, 2);
rim.position.set(-1.9, 3.4, -2.4);
rim.target.position.set(0, 1.0, 0);
const rim2 = new THREE.SpotLight(0xeef1ff, 60, 0, 0.62, 0.9, 2);
rim2.position.set(2.2, 3.1, -2.3);
rim2.target.position.set(0, 1.0, 0);
scene.add(rim, rim.target);
if (!LOW) scene.add(rim2, rim2.target);
const backLight = new THREE.SpotLight(0xffffff, 40, 0, 0.75, 1, 2); // charco de luz en el fondo (profundidad)
backLight.position.set(0, 3.2, 0.3);
backLight.target.position.set(0, 1.3, -3.2);
if (!LOW) scene.add(backLight, backLight.target);
// luces de la vista de producto (siguen a la prenda abierta)
const prodLight = new THREE.DirectionalLight(0xffffff, 0);
const prodSide = new THREE.DirectionalLight(0xfffaf5, 0);
const prodRimL = new THREE.DirectionalLight(0xe4ebff, 0);
const prodRimR = new THREE.DirectionalLight(0xe4ebff, 0);
const prodFill = new THREE.DirectionalLight(0xffffff, 0); // relleno grande desde la cámara
for (const l of LOW ? [prodLight, prodRimL, prodFill] : [prodLight, prodSide, prodRimL, prodRimR, prodFill]) scene.add(l, l.target);
const KEY_I = key.intensity, RIM_I = rim.intensity, RIM2_I = rim2.intensity, SIDE_I = side.intensity, BACK_I = backLight.intensity, HEMI_I = hemi.intensity;

// ---------------------------------------------------------------- texturas de apoyo
const loadMgr = new THREE.LoadingManager();
loadMgr.onProgress = (_u, done, total) => (ui.bar.style.width = Math.round((done / total) * 100) + '%');
const texLoader = new THREE.TextureLoader(loadMgr);
const maxAniso = renderer.capabilities.getMaxAnisotropy();

function radialTexture(stops) {
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d');
	const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
	stops.forEach(([o, a]) => gr.addColorStop(o, `rgba(255,255,255,${a})`));
	g.fillStyle = gr;
	g.fillRect(0, 0, 128, 128);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

// ---------------------------------------------------------------- ciclorama (piso y fondo en una pieza)
// Como en un estudio de foto: el piso sube en curva hasta la pared, sin esquina. Así el fondo
// se pierde en degradado y da profundidad. Sigue siendo el cemento de la versión actual.
const cementP = texLoader.loadAsync(asset('cemento.jpg'));
const cycMat = new THREE.MeshStandardMaterial({color: 0x8a8a8c, roughness: 0.92, metalness: 0});
function cycloramaGeometry() {
	const W = 22, zFront = 9, zCove = -2.0, R = 1.4, top = 8;
	// perfil (z, y) del piso a la pared
	const prof = [];
	for (let k = 0; k <= 12; k++) prof.push([lerp(zFront, zCove, k / 12), 0]);
	for (let k = 1; k <= 16; k++) {
		const a = (k / 16) * Math.PI / 2;
		prof.push([zCove - Math.sin(a) * R, R - Math.cos(a) * R]);
	}
	for (let k = 1; k <= 8; k++) prof.push([zCove - R, R + (top - R) * (k / 8)]);
	const nx = 24, pos = [], uv = [], idx = [];
	let run = 0;
	prof.forEach((p, j) => {
		if (j) run += Math.hypot(p[0] - prof[j - 1][0], p[1] - prof[j - 1][1]);
		for (let i = 0; i <= nx; i++) {
			const x = (i / nx - 0.5) * W;
			pos.push(x, p[1], p[0]);
			uv.push(x / 0.9, run / 0.9); // cemento repetido cada 90 cm, como antes
		}
	});
	for (let j = 0; j < prof.length - 1; j++)
		for (let i = 0; i < nx; i++) {
			const a = j * (nx + 1) + i, b = a + nx + 1;
			idx.push(a, a + 1, b, b, a + 1, b + 1);
		}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	g.setIndex(idx);
	g.computeVertexNormals();
	return g;
}
const cyc = new THREE.Mesh(cycloramaGeometry(), cycMat);
cyc.receiveShadow = true;
scene.add(cyc);
function applyCement(tex) {
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.anisotropy = maxAniso;
	tex.needsUpdate = true;
	cycMat.map = tex;
	// el mismo cemento como relieve muy leve: la luz rasante lo saca sin cambiar su color
	cycMat.bumpMap = tex;
	cycMat.bumpScale = 0.6;
	cycMat.needsUpdate = true;
}

// ---------------------------------------------------------------- sombra de contacto
// Donde el perchero toca el piso la sombra es oscura y apretada (la del foco no alcanza a
// dibujarla). Se calcula una sola vez desde abajo con una cámara ortográfica y se difumina.
function contactShadow(objects, w = 2.9, d = 1.2, res = LOW ? 256 : 512) {
	const rt = new THREE.WebGLRenderTarget(res, Math.round((res * d) / w));
	const rtB = rt.clone();
	const oc = new THREE.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0, 0.45);
	oc.rotation.x = Math.PI / 2; // mira hacia arriba desde el piso
	oc.position.y = -0.001;
	const depthMat = new THREE.ShaderMaterial({
		uniforms: {uFar: {value: 0.45}},
		vertexShader: 'varying float vH; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vH = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
		fragmentShader: 'uniform float uFar; varying float vH; void main(){ float a = pow(clamp(1.0 - vH / uFar, 0.0, 1.0), 2.2); gl_FragColor = vec4(0.0, 0.0, 0.0, a); }',
		side: THREE.DoubleSide,
	});
	const blur = new THREE.ShaderMaterial({
		uniforms: {tDiffuse: {value: null}, uDir: {value: new THREE.Vector2()}},
		vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
		fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;
			void main(){ vec4 s = vec4(0.0); float wsum = 0.0;
			for (int i = -6; i <= 6; i++) { float w = exp(-float(i*i) / 18.0); s += texture2D(tDiffuse, vUv + uDir * float(i)) * w; wsum += w; }
			gl_FragColor = s / wsum; }`,
		depthTest: false,
	});
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur);
	const qs = new THREE.Scene();
	qs.add(quad);
	const qc = new THREE.Camera();
	const tmp = new THREE.Scene();
	const prevBg = scene.background;
	tmp.overrideMaterial = depthMat;
	const parents = objects.map((o) => o.parent);
	objects.forEach((o) => tmp.add(o));
	const prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
	renderer.setClearColor(0x000000, 0);
	renderer.setRenderTarget(rt);
	renderer.clear();
	renderer.render(tmp, oc);
	for (let pass = 0; pass < 3; pass++) {
		const r = 1 + pass;
		blur.uniforms.tDiffuse.value = rt.texture;
		blur.uniforms.uDir.value.set(r / rt.width, 0);
		renderer.setRenderTarget(rtB);
		renderer.render(qs, qc);
		blur.uniforms.tDiffuse.value = rtB.texture;
		blur.uniforms.uDir.value.set(0, r / rt.height);
		renderer.setRenderTarget(rt);
		renderer.render(qs, qc);
	}
	renderer.setRenderTarget(null);
	renderer.setClearColor(prevCol, prevA);
	objects.forEach((o, i) => parents[i].add(o));
	scene.background = prevBg;
	rtB.dispose();
	depthMat.dispose();
	const plane = new THREE.Mesh(
		new THREE.PlaneGeometry(w, d),
		new THREE.MeshBasicMaterial({map: rt.texture, transparent: true, opacity: 0.85, depthWrite: false, fog: false}),
	);
	plane.rotation.x = -Math.PI / 2;
	plane.scale.y = -1; // la cámara de abajo ve el piso al revés
	plane.position.y = 0.0015;
	plane.renderOrder = 1;
	return plane;
}

// ---------------------------------------------------------------- perchero (el de la foto)
// Pintura electrostática negra (acabado industrial): base mate con capa satinada encima y la
// "piel de naranja" típica de la pintura en polvo. Refleja los softboxes como franjas suaves.
function orangePeel() {
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d');
	const img = g.createImageData(128, 128);
	let s = 7;
	const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	const h = new Float32Array(128 * 128);
	for (let k = 0; k < 90; k++) {
		const cx = r() * 128, cy = r() * 128, rad = 4 + r() * 9, amp = r() - 0.5;
		for (let y = -14; y <= 14; y++)
			for (let x = -14; x <= 14; x++) {
				const d = (x * x + y * y) / (rad * rad);
				if (d < 1) h[((Math.round(cy + y) + 128) % 128) * 128 + ((Math.round(cx + x) + 128) % 128)] += amp * (1 - d) * (1 - d);
			}
	}
	for (let i = 0; i < h.length; i++) {
		const v = 128 + h[i] * 60;
		img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
		img.data[i * 4 + 3] = 255;
	}
	g.putImageData(img, 0, 0);
	const t = new THREE.CanvasTexture(c);
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.repeat.set(30, 1.2);
	return t;
}
const metal = new THREE.MeshPhysicalMaterial({
	color: 0x0b0b0c, metalness: 0.15, roughness: 0.55,
	clearcoat: 1, clearcoatRoughness: 0.2, bumpMap: orangePeel(), bumpScale: 0.35, envMapIntensity: 1.25,
});

const rubber = new THREE.MeshStandardMaterial({color: 0x1c1c1c, roughness: 0.95});
const rack = new THREE.Group();
scene.add(rack);
const TUBE_R = 0.0135;
const FOOT_TOP = 0.148;
{
	const hx = RACK_L / 2, cr = 0.075;
	const V = (x, y) => new THREE.Vector3(x, y, 0);
	const path = new THREE.CurvePath();
	path.add(new THREE.LineCurve3(V(-hx, FOOT_TOP - 0.01), V(-hx, RAIL_Y - cr)));
	path.add(new THREE.QuadraticBezierCurve3(V(-hx, RAIL_Y - cr), V(-hx, RAIL_Y), V(-hx + cr, RAIL_Y)));
	path.add(new THREE.LineCurve3(V(-hx + cr, RAIL_Y), V(hx - cr, RAIL_Y)));
	path.add(new THREE.QuadraticBezierCurve3(V(hx - cr, RAIL_Y), V(hx, RAIL_Y), V(hx, RAIL_Y - cr)));
	path.add(new THREE.LineCurve3(V(hx, RAIL_Y - cr), V(hx, FOOT_TOP - 0.01)));
	const frame = new THREE.Mesh(new THREE.TubeGeometry(path, 700, TUBE_R, 20, false), metal);
	rack.add(frame);
	// perillas de arriba
	const knobG = new THREE.SphereGeometry(0.019, 24, 16);
	const neckG = new THREE.CylinderGeometry(0.007, 0.009, 0.02, 16);
	for (const s of [-1, 1]) {
		const k = new THREE.Mesh(knobG, metal);
		k.position.set(s * (hx - 0.095), RAIL_Y + TUBE_R + 0.026, 0);
		const n = new THREE.Mesh(neckG, metal);
		n.position.set(s * (hx - 0.095), RAIL_Y + TUBE_R + 0.008, 0);
		rack.add(k, n);
	}
	// patas en forma de arco (tubo rectangular)
	const sh = new THREE.Shape();
	const a = 0.26, t = 0.03, R = 0.05, r = 0.022, top = FOOT_TOP, inner = FOOT_TOP - t;
	sh.moveTo(-a, 0);
	sh.lineTo(-a, top - R);
	sh.quadraticCurveTo(-a, top, -a + R, top);
	sh.lineTo(a - R, top);
	sh.quadraticCurveTo(a, top, a, top - R);
	sh.lineTo(a, 0);
	sh.lineTo(a - t, 0);
	sh.lineTo(a - t, inner - r);
	sh.quadraticCurveTo(a - t, inner, a - t - r, inner);
	sh.lineTo(-a + t + r, inner);
	sh.quadraticCurveTo(-a + t, inner, -a + t, inner - r);
	sh.lineTo(-a + t, 0);
	sh.lineTo(-a, 0);
	const footG = new THREE.ExtrudeGeometry(sh, {depth: 0.03, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 14});
	footG.translate(0, 0.008, -0.015);
	footG.rotateY(Math.PI / 2);
	const padG = new THREE.BoxGeometry(0.042, 0.01, 0.04);
	for (const s of [-1, 1]) {
		const f = new THREE.Mesh(footG, metal);
		f.position.x = s * hx;
		rack.add(f);
		for (const z of [-a + t / 2, a - t / 2]) {
			const p = new THREE.Mesh(padG, rubber);
			p.position.set(s * hx, 0.005, z);
			rack.add(p);
		}
	}
	// las dos barras de abajo
	const barG = new THREE.CylinderGeometry(0.0115, 0.0115, RACK_L, 20);
	barG.rotateZ(Math.PI / 2);
	for (const z of [-0.085, 0.085]) {
		const b = new THREE.Mesh(barG, metal);
		b.position.set(0, FOOT_TOP - 0.006, z);
		rack.add(b);
	}
	rack.traverse((o) => {
		if (o.isMesh) {
			o.castShadow = true;
			o.receiveShadow = true;
		}
	});
}
scene.add(contactShadow([rack]));

// ---------------------------------------------------------------- gancho cromado
// cromo cepillado: rayitas finas a lo largo del alambre (roughness disparejo) y brillo estirado (anisotropy)
function scratchTex() {
	const c = document.createElement('canvas');
	c.width = 512;
	c.height = 64;
	const g = c.getContext('2d');
	g.fillStyle = 'rgb(0,70,0)';
	g.fillRect(0, 0, 512, 64);
	let s = 11;
	const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	for (let i = 0; i < 900; i++) {
		const y = r() * 64, x = r() * 512, l = 20 + r() * 160, v = 40 + r() * 90;
		g.strokeStyle = `rgba(0,${v | 0},0,${0.25 + r() * 0.5})`;
		g.lineWidth = 0.5 + r();
		g.beginPath();
		g.moveTo(x, y);
		g.lineTo(x + l, y + (r() - 0.5) * 1.5);
		g.stroke();
	}
	// manchitas de uso
	for (let i = 0; i < 40; i++) {
		g.fillStyle = `rgba(0,${120 + r() * 60 | 0},0,${0.15 + r() * 0.2})`;
		g.beginPath();
		g.ellipse(r() * 512, r() * 64, 4 + r() * 14, 1 + r() * 3, 0, 0, 7);
		g.fill();
	}
	const t = new THREE.CanvasTexture(c);
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.repeat.set(3, 1);
	t.anisotropy = 8;
	return t;
}
const chrome = new THREE.MeshPhysicalMaterial({color: 0xdedfe3, metalness: 1, roughness: 0.75, roughnessMap: scratchTex(), anisotropy: 0.55, anisotropyRotation: 0, envMapIntensity: 1.9});
const hookGeo = (() => {
	const R = 0.021, cy = TUBE_R + 0.0035 - R; // el arco descansa sobre el tubo
	const pts = [];
	for (let a = 218; a >= -38; a -= 8) {
		const r = (a * Math.PI) / 180;
		pts.push(new THREE.Vector3(Math.cos(r) * R, cy + Math.sin(r) * R, 0));
	}
	pts.push(new THREE.Vector3(0.011, -0.045, 0), new THREE.Vector3(0.002, -0.068, 0), new THREE.Vector3(0, -0.084, 0));
	const hook = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 0.0031, 14, false);
	// punta redondeada
	const tip = new THREE.SphereGeometry(0.0031, 12, 8);
	const p0 = pts[0];
	tip.translate(p0.x, p0.y, p0.z);
	return mergeGeos([hook, tip]);
})();
// el alambre torcido de abajo del gancho: dos hilos en espiral
const ferruleGeo = (() => {
	const parts = [];
	const top = -0.084, bot = -NECK - 0.012, turns = 3.2, rr = 0.0026;
	for (const off of [0, Math.PI]) {
		const pts = [];
		for (let k = 0; k <= 80; k++) {
			const u = k / 80, a = off + u * turns * Math.PI * 2;
			const rad = rr * Math.min(1, u * 6, (1 - u) * 6 + 0.35);
			pts.push(new THREE.Vector3(Math.cos(a) * rad, lerp(top, bot, u), Math.sin(a) * rad));
		}
		parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0023, 10, false));
	}
	return mergeGeos(parts);
})();
function mergeGeos(list) {
	// une geometrías no indexadas (posición, normal y uv)
	const gs = list.map((g) => (g.index ? g.toNonIndexed() : g));
	const out = new THREE.BufferGeometry();
	for (const k of ['position', 'normal', 'uv']) {
		const n = gs[0].attributes[k].itemSize;
		const arr = new Float32Array(gs.reduce((s, g) => s + g.attributes[k].array.length, 0));
		let o = 0;
		for (const g of gs) {
			arr.set(g.attributes[k].array, o);
			o += g.attributes[k].array.length;
		}
		out.setAttribute(k, new THREE.BufferAttribute(arr, n));
	}
	return out;
}

// ---------------------------------------------------------------- etiqueta de precio
function tagTexture(precio) {
	const c = document.createElement('canvas');
	c.width = 200;
	c.height = 320;
	const g = c.getContext('2d');
	g.fillStyle = '#ECEAE4';
	g.beginPath();
	g.roundRect(6, 6, 188, 308, 18);
	g.fill();
	// fibra del cartón
	g.save();
	g.clip();
	let s = precio;
	const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	for (let i = 0; i < 1400; i++) {
		g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${0.03 + r() * 0.05})` : `rgba(255,255,255,${0.2 + r() * 0.3})`;
		g.fillRect(r() * 200, r() * 320, 1 + r() * 5, 0.7);
	}
	g.restore();
	g.globalCompositeOperation = 'destination-out';
	g.beginPath();
	g.arc(100, 40, 11, 0, Math.PI * 2);
	g.fill();
	g.globalCompositeOperation = 'source-over';
	g.fillStyle = '#0a0a0a';
	g.textAlign = 'center';
	g.font = 'italic 700 40px Piazzolla, Georgia, serif';
	g.fillText('hustler$', 100, 118);
	g.fillRect(40, 140, 120, 2);
	g.font = '700 58px "Instrument Sans", sans-serif';
	g.fillText('$' + precio, 100, 215);
	g.font = '700 22px "Instrument Sans", sans-serif';
	g.fillText('MXN', 100, 252);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = maxAniso;
	return t;
}

// ---------------------------------------------------------------- prenda con volumen
// La foto recortada se vuelve una "almohada": el centro de la prenda se infla y las
// orillas quedan delgadas. Frente y espalda se juntan en la orilla.
function alphaGrid(img, w, h) {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = c.getContext('2d', {willReadFrequently: true});
	g.drawImage(img, 0, 0, w, h);
	const d = g.getImageData(0, 0, w, h).data;
	const a = new Float32Array(w * h);
	for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
	return a;
}
// pliegues de caída: los mismos para frente y espalda (la tela se dobla junta)
function drape(x, y, W, H, seed) {
	const yn = clamp(0.5 - y / H, 0, 1); // 0 arriba, 1 abajo
	let z = 0;
	for (let k = 0; k < 4; k++) {
		const lam = W * (0.16 + 0.07 * Math.sin(seed * 3.7 + k * 2.1));
		const ph = seed * 1.3 + k * 2.4;
		z += Math.sin((x + 0.012 * Math.sin(y * 9 + ph)) * (Math.PI * 2) / lam + ph) * (0.55 + 0.45 * Math.sin(seed + k));
	}
	return z * 0.0035 * Math.pow(yn, 1.4);
}
function inflated(img, W, H, depth, sign, seed = 0) {
	const sx = LOW ? 80 : 110, sy = Math.max(8, Math.round((sx * H) / W));
	const geo = new THREE.PlaneGeometry(W, H, sx, sy);
	// distancia al borde en una rejilla 2× más fina, luego suavizada: así la orilla no sale dentada
	const F = 2, fw = sx * F + 1, fh = sy * F + 1;
	const a = alphaGrid(img, fw, fh);
	let d = new Float32Array(fw * fh);
	for (let k = 0; k < d.length; k++) d[k] = a[k] > 0.5 ? 1e6 : 0;
	const at = (x, y) => (x < 0 || y < 0 || x >= fw || y >= fh ? 0 : d[y * fw + x]);
	for (let y = 0; y < fh; y++)
		for (let x = 0; x < fw; x++) {
			const k = y * fw + x;
			if (d[k]) d[k] = Math.min(d[k], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414);
		}
	for (let y = fh - 1; y >= 0; y--)
		for (let x = fw - 1; x >= 0; x--) {
			const k = y * fw + x;
			if (d[k]) d[k] = Math.min(d[k], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414);
		}
	for (let pass = 0; pass < 2; pass++) {
		const o = new Float32Array(d.length);
		for (let y = 0; y < fh; y++)
			for (let x = 0; x < fw; x++) {
				let sum = 0;
				for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += at(x + i, y + j);
				o[y * fw + x] = sum / 9;
			}
		d = o;
	}
	const cell = W / (sx * F), R = 0.11;
	const pos = geo.attributes.position;
	for (let j = 0; j <= sy; j++)
		for (let i = 0; i <= sx; i++) {
			const dm = Math.max(0, d[j * F * fw + i * F] - 0.5) * cell;
			const u = Math.min(dm / R, 1);
			const xn = (i / sx) * 2 - 1;
			// orilla delgada que sube suave hacia el centro
			const z = depth * u * u * (3 - 2 * u) + 0.008 * (1 - xn * xn) * Math.min(dm / 0.04, 1);
			const px = pos.getX(j * (sx + 1) + i), py = pos.getY(j * (sx + 1) + i);
			pos.setZ(j * (sx + 1) + i, z * sign + drape(px, py, W, H, seed) * Math.min(dm / 0.05, 1));
		}
	if (sign < 0) {
		const idx = geo.index.array;
		for (let i = 0; i < idx.length; i += 3) {
			const t = idx[i + 1];
			idx[i + 1] = idx[i + 2];
			idx[i + 2] = t;
		}
	}
	geo.computeVertexNormals();
	return geo;
}
function alphaSampler(img) {
	const w = 96, h = Math.round((96 * img.height) / img.width);
	const data = alphaGrid(img, w, h);
	return (u, v) => data[Math.round((1 - v) * (h - 1)) * w + Math.round(u * (w - 1))] || 0;
}

// ---------------------------------------------------------------- tela
// Cada tipo de tela tiene su propio tejido (mapa normal repetible, ver tools/texturas-pro.py):
// jersey en las playeras, felpa en hoodies y sudaderas. Se mezcla con el relieve sacado de la
// foto de cada prenda y casi desaparece sobre la tinta del estampado (la tinta es lisa).
const px1 = (r, g, b) => {
	const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
	t.needsUpdate = true;
	return t;
};
const FLAT_N = px1(128, 128, 255); // relieve plano mientras carga el de la prenda
const FLAT_M = px1(255, 240, 0); // sin sombra de orilla, algodón mate
const tejido = (name) => {
	const t = texLoader.load(asset(`prendas/tejido-${name}.webp`));
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.NoColorSpace;
	t.anisotropy = Math.min(8, maxAniso);
	return t;
};
const TEJIDO = {jersey: tejido('jersey'), felpa: tejido('felpa')};
const TILE_M = {jersey: 0.02, felpa: 0.024}; // metros que mide un mosaico del tejido
function garmentMaterial(map, tipo, dark, W, H) {
	const fleece = tipo !== 'playera';
	const kind = fleece ? 'felpa' : 'jersey';
	const mat = new THREE.MeshPhysicalMaterial({
		map, alphaTest: 0.5, alphaToCoverage: true, metalness: 0, side: THREE.DoubleSide, envMapIntensity: dark ? 0.9 : 0.6,
		roughness: 1, roughnessMap: FLAT_M, aoMap: FLAT_M, aoMapIntensity: 0.9,
		// el relieve sale de la foto: en tela blanca cualquier sombra de la foto se vuelve arruga, así que va más suave
		normalMap: FLAT_N, normalScale: new THREE.Vector2().setScalar(dark ? (fleece ? 0.35 : 0.45) : fleece ? 0.16 : 0.14),
		// algodón: casi sin reflejo especular; la felpa perchada tiene más "pelusa" (sheen) que el jersey
		specularIntensity: fleece ? 0.28 : 0.38,
		sheen: fleece ? 1 : 0.65, sheenRoughness: fleece ? 0.9 : 0.72,
		sheenColor: new THREE.Color(dark ? (fleece ? 0x2a2a2f : 0x1e1e22) : fleece ? 0x2a2a2a : 0x1e1e1e),
	});
	const u = {
		detailMap: {value: TEJIDO[kind]},
		detailRepeat: {value: new THREE.Vector2(W / TILE_M[kind], H / TILE_M[kind])},
		detailScale: {value: (fleece ? 0.5 : 0.42) * (dark ? 1 : 1.35)},
	};
	mat.onBeforeCompile = (sh) => {
		Object.assign(sh.uniforms, u);
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\nuniform sampler2D detailMap; uniform vec2 detailRepeat; uniform float detailScale;')
			.replace(
				'#include <normal_fragment_maps>',
				THREE.ShaderChunk.normal_fragment_maps.replace(
					'mapN.xy *= normalScale;',
					`mapN.xy *= normalScale;
					vec3 detN = texture2D( detailMap, vNormalMapUv * detailRepeat ).xyz * 2.0 - 1.0;
					float fabricAmt = smoothstep( 0.7, 0.9, texture2D( roughnessMap, vRoughnessMapUv ).g );
					mapN.xy += detN.xy * detailScale * mix( 0.25, 1.0, fabricAmt );`,
				),
			);
	};
	mat.customProgramCacheKey = () => 'tela-ha';
	return mat;
}
// Paso 2: foto completa + relieve + brillo, una prenda a la vez (primero la que está abierta).
let upgrading = null;
function upgradeGarments() {
	if (upgrading) return upgrading;
	const loader = new THREE.TextureLoader();
	const load = (url, color) =>
		new Promise((res) =>
			loader.load(url, (t) => {
				t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
				t.anisotropy = maxAniso;
				res(t);
			}, undefined, () => res(null)),
		);
	const one = async (g) => {
		g.hd = true;
		const [f, b, nf, mf, nb, mb] = await Promise.all([
			load(asset(`prendas/${g.slug}-frente.webp`), true), load(asset(`prendas/${g.slug}-espalda.webp`), true),
			...['frente-n', 'frente-m', 'espalda-n', 'espalda-m'].map((k) => load(asset(`prendas/${g.slug}-${k}.webp`), false)),
		]);
		for (const [mat, map, nrm, orm] of [[g.front.material, f, nf, mf], [g.back.material, b, nb, mb]]) {
			if (map) {
				const old = mat.map;
				mat.map = map;
				old.dispose();
			}
			if (nrm) mat.normalMap = nrm;
			if (orm) mat.roughnessMap = mat.aoMap = orm;
		}
	};
	upgrading = (async () => {
		for (;;) {
			const next = (S.sel && !S.sel.hd && S.sel) || G.find((g) => g.slug === HERO && !g.hd) || G.find((g) => !g.hd);
			if (!next) break;
			await one(next);
		}
	})();
	return upgrading;
}

const G = []; // prendas
const pickables = [];
async function buildGarments() {
	const meta = await (await fetch(asset('prendas/prendas.json'))).json();
	await Promise.all([
		document.fonts.load('700 40px "Instrument Sans"'),
		document.fonts.load('italic 700 40px Piazzolla'),
		document.fonts.load('500 14px "Instrument Sans"'),
	]).catch(() => {});
	const tags = {550: tagTexture(550), 650: tagTexture(650)};
	// cartoncito un poco doblado
	const tagGeo = new THREE.PlaneGeometry(0.046, 0.0736, 6, 10);
	{
		const p = tagGeo.attributes.position;
		for (let k = 0; k < p.count; k++) p.setZ(k, 0.0022 * Math.cos((p.getX(k) / 0.023) * 1.4) + 0.003 * (p.getY(k) / 0.0368) ** 2);
		tagGeo.computeVertexNormals();
	}
	const loadTex = (url) =>
		new Promise((res, rej) =>
			texLoader.load(url, (t) => {
				t.colorSpace = THREE.SRGBColorSpace;
				t.anisotropy = maxAniso;
				res(t);
			}, undefined, rej),
		);
	const texes = await Promise.all(meta.flatMap((m) => [loadTex(asset(`prendas/${m.slug}-frente-s.webp`)), loadTex(asset(`prendas/${m.slug}-espalda-s.webp`))]));
	const n = meta.length;
	meta.forEach((m, i) => {
		const info = CATALOGO[m.slug] || {nombre: m.slug, precio: 550};
		const H = ALTO[m.tipo], W = (H * m.w) / m.h, depth = GROSOR[m.tipo];
		const tf = texes[i * 2], tb = texes[i * 2 + 1];
		const dark = parseInt(m.tela.slice(1, 3), 16) < 80;
		const front = new THREE.Mesh(inflated(tf.image, W, H, depth, 1, i + 1), garmentMaterial(tf, m.tipo, dark, W, H));
		const back = new THREE.Mesh(inflated(tb.image, W, H, depth, -1, i + 1), garmentMaterial(tb, m.tipo, dark, W, H));
		const body = new THREE.Group();
		body.add(front, back);
		body.position.y = -NECK + m.cuello[1] * H - H / 2;
		const pivot = new THREE.Group();
		const hook = new THREE.Mesh(hookGeo, chrome);
		const ferrule = new THREE.Mesh(ferruleGeo, chrome);
		const tag = new THREE.Mesh(tagGeo, new THREE.MeshStandardMaterial({map: tags[info.precio], alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide}));
		const tagPos = new THREE.Vector3(0.042, -NECK - 0.062, depth + 0.03);
		tag.position.copy(tagPos);
		tag.rotation.z = -0.22;
		const hole = new THREE.Vector3(0.042 + Math.sin(0.22) * 0.0368 * 0.78, -NECK - 0.062 + 0.0368 * 0.78, depth + 0.03);
		const from = new THREE.Vector3(0, -NECK + 0.004, 0.004);
		const len = hole.distanceTo(from);
		const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, len, 6), new THREE.MeshPhysicalMaterial({color: 0x111111, roughness: 0.8, sheen: 1, sheenColor: 0x555555, sheenRoughness: 0.5}));
		string.position.copy(from).add(hole).multiplyScalar(0.5);
		string.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), hole.clone().sub(from).normalize());
		pivot.add(hook, ferrule, body, tag, string);
		pivot.traverse((o) => {
			if (o.isMesh) {
				o.castShadow = true;
				o.receiveShadow = true;
			}
		});
		scene.add(pivot);
		const jitter = Math.sin(i * 12.9898) * 0.06;
		const g = {
			i, slug: m.slug, tipo: m.tipo, cat: m.tipo === 'playera' ? 'playera' : 'abrigo',
			nombre: info.nombre, extra: info.extra, precio: info.precio, src: asset(`prendas/${m.slug}-frente.webp`), aspect: m.w / m.h,
			backIsPhoto: ESPALDA_FOTO.has(m.slug), hd: false, dark,
			W, H, pivot, body, front, back,
			mats: [front.material, back.material, tag.material],
			top: 0.03, bottom: body.position.y - H / 2,
			baseX: (i - (n - 1) / 2) * SP, baseRot: -1.19 + jitter,
			rot: new Spring(-1.19 + jitter, 70, 11), pull: new Spring(0, 80, 14), off: new Spring(0, 70, 14),
			dim: 1, sway: Math.sin(i * 3.1) * 6,
			alphaF: alphaSampler(tf.image), alphaB: alphaSampler(tb.image),
		};
		front.userData.g = back.userData.g = g;
		front.userData.side = 'f';
		back.userData.side = 'b';
		pickables.push(front, back);
		G.push(g);
	});
}

// ---------------------------------------------------------------- polvo y haz de luz
const DUST_N = LOW ? 160 : 320;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(DUST_N * 3), dustCol = new Float32Array(DUST_N * 3), dustSeed = new Float32Array(DUST_N * 4);
for (let i = 0; i < DUST_N; i++) {
	const r = (k) => {
		const x = Math.sin(i * 91.7 + k * 47.3) * 43758.5453;
		return x - Math.floor(x);
	};
	dustSeed.set([r(1), r(2), r(3), r(4)], i * 4);
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
const dust = new THREE.Points(
	dustGeo,
	new THREE.PointsMaterial({size: 0.016, map: radialTexture([[0, 1], [0.35, 0.6], [1, 0]]), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false}),
);
dust.frustumCulled = false;
scene.add(dust);

const beamDir = key.target.position.clone().sub(key.position);
const beamLen = beamDir.length() * 1.08;
beamDir.normalize();
const beamGeo = new THREE.CylinderGeometry(0.05, Math.tan(key.angle * 0.86) * beamLen, beamLen, 64, 1, true);
beamGeo.translate(0, -beamLen / 2, 0);
const beam = new THREE.Mesh(
	beamGeo,
	new THREE.ShaderMaterial({
		uniforms: {uO: {value: 0}},
		vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
			void main(){ vY = -position.y / ${beamLen.toFixed(3)};
			vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz);
			gl_Position = projectionMatrix * mv; }`,
		fragmentShader: `uniform float uO; varying float vY; varying vec3 vN; varying vec3 vV;
			void main(){ float f = pow(abs(dot(vN, vV)), 2.2);
			float a = f * smoothstep(0.0, 0.18, vY) * (1.0 - smoothstep(0.55, 1.0, vY)) * uO;
			gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * a, 1.0); }`,
		transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
	}),
);
beam.position.copy(key.position);
beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), beamDir);
scene.add(beam);

// cortina oscura y halo detrás de la prenda abierta
const dimmer = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({color: 0x050505, transparent: true, opacity: 0, depthWrite: false, fog: false}));
dimmer.renderOrder = 2;
cam.add(dimmer);
const halo = new THREE.Sprite(new THREE.SpriteMaterial({map: radialTexture([[0, 0.55], [0.4, 0.18], [1, 0]]), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, fog: false}));
halo.renderOrder = 3;
scene.add(halo);

// ---------------------------------------------------------------- música
const music = (() => {
	const off = {play() {}, stop() {}, step() {}, prefetch() {}};
	if (VIDEO) return off;
	const audio = new Audio();
	audio.preload = 'auto';
	let on = true;
	try {
		on = localStorage.getItem('ha-musica') !== '0';
	} catch (e) {}
	const songs = {}; // slug -> promesa con la lista de urls de adelanto
	let cur = null, want = 0, vol = 0, token = 0, unlocked = false, n = 0;
	const jsonp = (url, cbParam = 'callback') =>
		new Promise((res, rej) => {
			const cb = '__ha_cb' + ++n, s = document.createElement('script');
			const done = () => {
				clearTimeout(tm);
				delete window[cb];
				s.remove();
			};
			const tm = setTimeout(() => (done(), rej(new Error('tiempo'))), 9000);
			window[cb] = (d) => (done(), res(d));
			s.onerror = () => (done(), rej(new Error('red')));
			s.src = url + (url.includes('?') ? '&' : '?') + cbParam + '=' + cb;
			document.head.appendChild(s);
		});
	const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
	const okArtist = (m, name) => m.a.some((a) => norm(name).includes(norm(a)));
	const okTitle = (m, name) => norm(name).includes(norm(m.t));
	async function apple(m) {
		const term = encodeURIComponent(m.a[0] + ' ' + m.t);
		const r = await jsonp(`https://itunes.apple.com/search?media=music&entity=song&limit=25&term=${term}`);
		const hit = (r.results || []).find((x) => x.previewUrl && okArtist(m, x.artistName) && okTitle(m, x.trackName));
		return hit && hit.previewUrl;
	}
	async function deezer(m) {
		const q = encodeURIComponent(`artist:"${m.a[0]}" track:"${m.t}"`);
		let r = await jsonp(`https://api.deezer.com/search?q=${q}&output=jsonp`);
		let hit = (r.data || []).find((x) => x.preview && okArtist(m, x.artist && x.artist.name) && okTitle(m, x.title));
		if (!hit) {
			r = await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(m.a[0] + ' ' + m.t)}&output=jsonp`);
			hit = (r.data || []).find((x) => x.preview && okArtist(m, x.artist && x.artist.name) && okTitle(m, x.title));
		}
		return hit && hit.preview;
	}
	const get = (slug) => {
		if (!songs[slug]) {
			const m = MUSICA[slug];
			const p = !m ? Promise.resolve([]) : Promise.all([apple(m).catch(() => null), deezer(m).catch(() => null)]).then((l) => l.filter(Boolean));
			p.then((l) => (p.done = l));
			songs[slug] = p;
		}
		return songs[slug];
	};
	// iPhone: el audio solo arranca con un toque; el primer toque "desbloquea" este reproductor
	const silent = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YZABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
	addEventListener('pointerdown', () => {
		if (unlocked) return;
		unlocked = true;
		if (!audio.src) {
			audio.src = silent;
			audio.play().then(() => audio.pause()).catch(() => {});
		}
	}, {capture: true});
	function refresh() {
		ui.sound.classList.toggle('off', !on);
		ui.sound.setAttribute('aria-label', on ? 'Silenciar música' : 'Activar música');
		ui.sound.hidden = !cur || !cur.urls || !cur.urls.length;
	}
	function start() {
		if (!cur || !cur.urls || !cur.urls.length || !on) return;
		const url = cur.urls[cur.k || 0];
		if (audio.src !== url) audio.src = url;
		if (!audio.paused && audio.src === url) return;
		vol = 0;
		try {
			audio.volume = 0;
		} catch (e) {}
		want = 0.85;
		audio.play().catch(() => {});
	}
	// si una fuente no carga, probar con la otra
	audio.addEventListener('error', () => {
		if (cur && cur.urls && audio.src === cur.urls[cur.k || 0] && (cur.k || 0) + 1 < cur.urls.length) {
			cur.k = (cur.k || 0) + 1;
			start();
		}
	});
	// por si el navegador no dejó arrancar el audio en el primer evento: reintentar en el toque/clic
	const kick = () => cur && audio.paused && start();
	canvas.addEventListener('click', kick);
	canvas.addEventListener('touchend', kick, {passive: true});
	ui.sound.addEventListener('click', () => {
		on = !on;
		try {
			localStorage.setItem('ha-musica', on ? '1' : '0');
		} catch (e) {}
		if (!on) {
			want = 0;
			audio.pause();
		} else start();
		refresh();
	});
	return {
		prefetch() {
			// de a poco para no saturar las búsquedas
			Object.keys(MUSICA).forEach((slug, i) => setTimeout(() => get(slug), i * 250));
		},
		play(g) {
			const t = ++token;
			cur = {g, urls: null, k: 0};
			refresh();
			const go = (urls) => {
				if (t !== token) return;
				cur.urls = urls;
				refresh();
				start();
			};
			const p = get(g.slug);
			// si ya se tiene la canción se toca en este mismo toque (así lo pide el iPhone)
			if (p.done !== undefined) go(p.done);
			else p.then(go);
		},
		stop() {
			const t = ++token;
			cur = null;
			want = 0;
			refresh();
			setTimeout(() => t === token && audio.pause(), 600);
		},
		step(dt) {
			if (audio.paused) return;
			vol = damp(vol, want, want > vol ? 2.5 : 8, dt);
			try {
				audio.volume = clamp(vol, 0, 1);
			} catch (e) {}
		},
	};
})();

// ---------------------------------------------------------------- estado
const S = {
	t: 0,
	hover: -1,
	kbd: -1,
	hoverAmt: 0,
	labelFor: -1,
	sel: null,
	selP: 0,
	selTarget: 0,
	spin: new Spring(0, 36, 11),
	lastDrag: -1e9,
	filter: 'todo',
	drawerOpen: 0,
	drawerE: 0,
	panelE: 0,
	cart: [],
	size: null,
	badge: new Spring(0, 260, 16),
	fly: null,
	pointer: new THREE.Vector2(), // en NDC
	pointerPx: {x: -1, y: -1},
	pointerIn: false,
	down: null,
	lastInput: -1e9,
	attract: {i: -1, until: 0, next: 3, k: 0},
	hide: 0,
	hideE: 0,
	light: VIDEO ? 0 : 1,
	uiE: VIDEO ? 0 : 1,
	cam: {lookX: 0, lookY: 0.9, dist: 6, elev: 0.08, yaw: 0},
	camOverride: null,
	parallax: {x: 0, y: 0},
	events: [],
	// zoom de la prenda abierta: 1 = normal, hasta 3.2. pan = corrimiento en metros (plano de la prenda)
	zoom: 1,
	zoomV: 1,
	pan: {x: 0, y: 0},
	panV: {x: 0, y: 0},
	view: {halfW: 1, halfH: 1, ndcX: 0, ndcY: 0},
	fling: 0, // giro que sigue después de soltar (rad/s)
	autoHid: false,
	pointers: new Map(),
	pinch: null,
	lastTap: null,
};
const ZOOM_MAX = 3.2;
const ray = new THREE.Raycaster();

// ---------------------------------------------------------------- cámara
const isPortrait = () => innerWidth / innerHeight < 1;
function overview() {
	const vf = THREE.MathUtils.degToRad(cam.fov) / 2;
	const portrait = isPortrait();
	const halfW = portrait ? 1.06 : 1.2;
	const distW = halfW / (Math.tan(vf) * cam.aspect);
	const distH = (1.68 / 1.5) / Math.tan(vf);
	const dist = Math.max(distW, distH);
	const halfVis = dist * Math.tan(vf);
	return {lookX: 0, lookY: 0.82 + halfVis * (portrait ? 0.02 : 0.08), dist, elev: 0.075, yaw: 0};
}
function placeCamera(c) {
	const lx = c.lookX + S.parallax.x * 0.25, ly = c.lookY;
	const yaw = c.yaw + S.parallax.x * 0.05;
	const elev = c.elev + S.parallax.y * 0.02;
	cam.position.set(lx + Math.sin(yaw) * c.dist, ly + elev * c.dist, Math.cos(yaw) * c.dist);
	cam.lookAt(lx, ly, 0);
}
function resize() {
	const w = innerWidth, h = innerHeight;
	renderer.setSize(w, h, false);
	cam.aspect = w / h;
	cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
Object.assign(S.cam, overview());

// dónde va la prenda abierta (en coordenadas de la cámara)
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
function showcase(g, out) {
	const vf = THREE.MathUtils.degToRad(cam.fov) / 2;
	const portrait = isPortrait();
	const span = g.top - g.bottom;
	// con los detalles ocultos la prenda se agranda y se centra
	const hd = ease(S.hideE);
	const t2 = 2 * Math.tan(vf);
	const dShow = span / ((portrait ? 0.4 : 0.6) * t2);
	// más grande, pero sin salirse a los lados (en vertical la pantalla es angosta) y nunca más chica
	const dFit = Math.max(span / ((portrait ? 0.62 : 0.74) * t2), g.W / (0.94 * t2 * cam.aspect));
	// zoom: la cámara no se mueve, la prenda se acerca (así la cortina y el halo siguen igual)
	const d = lerp(dShow, Math.min(dShow, dFit), hd) / S.zoomV;
	const halfH = d * Math.tan(vf), halfW = halfH * cam.aspect;
	const ndcX = portrait ? 0 : lerp(-0.3, 0, hd);
	const ndcY = portrait ? lerp(0.26, 0.02, hd) : -0.02;
	const mid = (g.top + g.bottom) / 2;
	Object.assign(S.view, {halfW, halfH, ndcX, ndcY, d});
	out.set(ndcX * halfW + S.panV.x, ndcY * halfH - mid + S.panV.y, -d).applyMatrix4(cam.matrixWorld);
	return d;
}

// ---------------------------------------------------------------- acciones
function pickAt(ndc) {
	ray.setFromCamera(ndc, cam);
	const hits = ray.intersectObjects(pickables, false);
	for (const h of hits) {
		const g = h.object.userData.g;
		if (g === S.sel) continue;
		if (S.filter !== 'todo' && g.cat !== S.filter) continue;
		const a = (h.object.userData.side === 'f' ? g.alphaF : g.alphaB)(h.uv.x, h.uv.y);
		if (a > 0.5) return g;
	}
	return null;
}
function select(g) {
	if (!g || S.sel) return;
	S.sel = g;
	S.selTarget = 1;
	S.spin.v = S.spin.t = g.rot.v;
	S.spin.vel = 0;
	S.spinAuto = 0;
	S.size = null;
	S.hide = 0;
	ui.sizes.forEach((b) => b.setAttribute('aria-pressed', 'false'));
	ui.pSizeTxt.textContent = 'Elige una';
	ui.pKicker.textContent = g.tipo === 'playera' ? 'Nuevo drop · Boxy fit' : 'Nuevo drop';
	ui.pName.textContent = g.nombre;
	ui.pLine.textContent = g.extra ? `${LINEA[g.tipo]} · ${g.extra}` : LINEA[g.tipo];
	ui.pPrice.textContent = '$' + g.precio;
	S.hover = -1;
	S.selAt = S.t;
	S.zoom = S.zoomV = 1;
	S.pan.x = S.pan.y = S.panV.x = S.panV.y = 0;
	if (!g.hd) {
		// que esta prenda sea la siguiente en recibir su foto completa
		upgrading = null;
		upgradeGarments();
	}
	music.play(g);
	log('select');
}
function deselect() {
	if (!S.sel) return;
	S.selTarget = 0;
	setZoom(1);
	S.fling = 0;
	music.stop();
	// dejar el giro entre -π y π para que regrese por el camino corto
	const tw = Math.PI * 2;
	const k = Math.round(S.spin.v / tw) * tw;
	S.spin.v -= k;
	S.spin.t -= k;
	log('back');
}
// zoom hacia un punto de la pantalla (ndc): ese punto de la prenda queda al centro
function setZoom(z, ndc) {
	const g = S.sel;
	z = clamp(z, 1, ZOOM_MAX);
	if (g && ndc && z > 1.01) {
		const v = S.view;
		// punto tocado medido desde el centro de la prenda, en metros
		const lx = ndc.x * v.halfW - (v.ndcX * v.halfW + S.panV.x);
		const ly = ndc.y * v.halfH - (v.ndcY * v.halfH + S.panV.y);
		S.pan.x = -lx;
		S.pan.y = -ly;
	}
	if (z <= 1.01) S.pan.x = S.pan.y = 0;
	S.zoom = z;
	clampPan();
	// con zoom se esconde la ficha para ver la prenda completa; al regresar vuelve sola
	if (z > 1.01 && !S.hide) {
		S.hide = 1;
		S.autoHid = true;
	} else if (z <= 1.01 && S.autoHid) {
		S.hide = 0;
		S.autoHid = false;
	}
}
function clampPan() {
	const g = S.sel;
	if (!g) return;
	const k = clamp((S.zoom - 1) / (ZOOM_MAX - 1), 0, 1);
	const span = g.top - g.bottom;
	S.pan.x = clamp(S.pan.x, -g.W * 0.5 * k - 0.02, g.W * 0.5 * k + 0.02);
	S.pan.y = clamp(S.pan.y, -span * 0.5 * k - 0.02, span * 0.5 * k + 0.02);
}
function chooseSize(i) {
	S.size = ui.sizes[i].textContent;
	ui.sizes.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
	ui.pSizeTxt.textContent = 'Talla ' + S.size;
	log('tick');
}
function addToCart() {
	const g = S.sel;
	if (!g || S.fly) return;
	if (!S.size) {
		ui.pSizeTxt.textContent = 'Elige tu talla ↓';
		S.sizeNudge = 1;
		return;
	}
	S.cart.push({slug: g.slug, nombre: g.nombre, tipo: g.tipo, precio: g.precio, talla: S.size, src: g.src});
	renderCart();
	const r = screenRect(g);
	ui.fly.src = g.src;
	S.fly = {p: 0, from: r, g};
	log('add');
}
function renderCart() {
	ui.items.innerHTML = '';
	if (!S.cart.length) ui.items.innerHTML = '<p class="empty">Todavía no agregas nada.</p>';
	S.cart.forEach((it, idx) => {
		const row = document.createElement('div');
		row.className = 'item';
		row.innerHTML = `<img alt="" src="${it.src}"><div><b></b><small></small><br><button class="x" type="button">Quitar</button></div><span class="p">$${it.precio}</span>`;
		row.querySelector('b').textContent = it.nombre;
		row.querySelector('small').textContent = `${LINEA[it.tipo]} · Talla ${it.talla}`;
		row.querySelector('.x').addEventListener('click', () => {
			S.cart.splice(idx, 1);
			renderCart();
		});
		ui.items.appendChild(row);
	});
	ui.total.textContent = '$' + S.cart.reduce((s, it) => s + it.precio, 0) + ' MXN';
	ui.badge.textContent = S.cart.length;
	S.badge.t = S.cart.length ? 1 : 0;
}
function setFilter(f) {
	S.filter = f;
	[...ui.tabs.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === f)));
}
function log(name) {
	S.events.push({t: +S.t.toFixed(3), name});
}

// rectángulo en pantalla de una prenda (para el vuelo al carrito)
function screenRect(g) {
	g.pivot.updateMatrixWorld();
	const top = _v.set(0, g.bottom + g.H, 0).applyMatrix4(g.pivot.matrixWorld).project(cam);
	const bot = _v2.set(0, g.bottom, 0).applyMatrix4(g.pivot.matrixWorld).project(cam);
	const W = innerWidth, H = innerHeight;
	const y0 = (1 - top.y) * 0.5 * H, y1 = (1 - bot.y) * 0.5 * H;
	return {x: (top.x + 1) * 0.5 * W, y: (y0 + y1) / 2, h: Math.abs(y1 - y0)};
}
function toScreen(v) {
	const p = v.clone().project(cam);
	return {x: (p.x + 1) * 0.5 * innerWidth, y: (1 - p.y) * 0.5 * innerHeight, z: p.z};
}

// ---------------------------------------------------------------- entrada (mouse / dedo)
function setPointer(x, y) {
	S.pointerPx = {x, y};
	S.pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
}
if (!VIDEO) {
	const ndcOf = (x, y) => ({x: (x / innerWidth) * 2 - 1, y: -(y / innerHeight) * 2 + 1});
	const pinchDist = () => {
		const [p, q] = [...S.pointers.values()];
		return Math.hypot(p.x - q.x, p.y - q.y);
	};
	canvas.addEventListener('pointermove', (e) => {
		if (S.pointers.has(e.pointerId)) S.pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
		setPointer(e.clientX, e.clientY);
		S.pointerIn = e.pointerType === 'mouse' || !!S.down;
		S.lastInput = S.t;
		// pellizco con dos dedos: zoom de la prenda abierta
		if (S.pinch && S.pointers.size === 2) {
			setZoom(S.pinch.z * (pinchDist() / S.pinch.d));
			return;
		}
		if (S.down) {
			const dx = e.clientX - S.down.lx, dy = e.clientY - S.down.ly;
			if (Math.abs(e.clientX - S.down.x) + Math.abs(e.clientY - S.down.y) > 8) S.down.moved = true;
			if (S.sel && S.down.onSel && S.down.moved) {
				if (S.zoom > 1.01) {
					// con zoom, arrastrar mueve la prenda (para recorrer el estampado de cerca)
					const mpp = (2 * S.view.halfW) / innerWidth;
					S.pan.x += dx * mpp;
					S.pan.y -= dy * mpp;
					clampPan();
				} else {
					S.spin.t += dx * 0.012;
					// velocidad del dedo para que la prenda siga girando al soltarla
					const dt = Math.max(1 / 240, (e.timeStamp - S.down.ts) / 1000);
					S.down.vel = lerp(S.down.vel, (dx * 0.012) / dt, 0.35);
				}
				S.lastDrag = S.t;
				canvas.classList.add('dragging');
			}
			S.down.lx = e.clientX;
			S.down.ly = e.clientY;
			S.down.ts = e.timeStamp;
		}
	});
	canvas.addEventListener('pointerdown', (e) => {
		canvas.setPointerCapture(e.pointerId);
		S.pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
		setPointer(e.clientX, e.clientY);
		S.pointerIn = true;
		S.lastInput = S.t;
		S.fling = 0;
		if (S.sel && S.pointers.size === 2) {
			S.pinch = {d: Math.max(20, pinchDist()), z: S.zoom};
			S.down = null;
			return;
		}
		S.down = {x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, ts: e.timeStamp, vel: 0, t: S.t, moved: false, onSel: !!S.sel, type: e.pointerType};
	});
	const up = (e) => {
		S.pointers.delete(e.pointerId);
		if (S.pinch) {
			if (S.pointers.size < 2) S.pinch = null;
			return;
		}
		if (!S.down) return;
		const d = S.down;
		S.down = null;
		canvas.classList.remove('dragging');
		if (e.type === 'pointercancel') return;
		// soltar girando: inercia (si el dedo se quedó quieto antes de soltar, no)
		if (d.moved && S.sel && S.zoom <= 1.01 && e.timeStamp - d.ts < 90) S.fling = clamp(d.vel, -14, 14);
		if (!d.moved) {
			if (S.drawerOpen) S.drawerOpen = 0;
			else if (S.sel) {
				const hits = (ray.setFromCamera(S.pointer, cam), ray.intersectObjects([S.sel.front, S.sel.back], false));
				// doble toque en la prenda: acercar ahí / regresar
				const now = e.timeStamp, lt = S.lastTap;
				if (hits.length && lt && now - lt.t < 320 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 40) {
					setZoom(S.zoom > 1.01 ? 1 : 2.4, ndcOf(e.clientX, e.clientY));
					S.lastTap = null;
					log('zoom');
				} else {
					S.lastTap = {t: now, x: e.clientX, y: e.clientY};
					if (!hits.length && S.zoom <= 1.01) deselect();
					else if (!hits.length) setZoom(1);
				}
			} else select(pickAt(S.pointer));
		}
		if (d.type !== 'mouse') S.pointerIn = false;
	};
	canvas.addEventListener('pointerup', up);
	canvas.addEventListener('pointercancel', up);
	// rueda del mouse / trackpad: zoom hacia donde está el cursor
	canvas.addEventListener('wheel', (e) => {
		if (!S.sel) return;
		e.preventDefault();
		const z = S.zoom * Math.exp(-clamp(e.deltaY, -120, 120) * 0.0022);
		setZoom(z, S.zoom <= 1.01 && z > 1.01 ? ndcOf(e.clientX, e.clientY) : null);
	}, {passive: false});
	canvas.addEventListener('pointerleave', (e) => {
		if (e.pointerType === 'mouse') S.pointerIn = false;
	});
	// teclado: flechas para recorrer el perchero, Enter para abrir
	addEventListener('keydown', (e) => {
		if (!S.sel && !S.drawerOpen && G.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
			const n = G.length;
			let k = S.kbd < 0 ? (e.key === 'ArrowRight' ? -1 : n) : S.kbd;
			do k = (k + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
			while (S.filter !== 'todo' && G[k].cat !== S.filter && k !== S.kbd);
			S.kbd = k;
			S.lastInput = S.t;
			e.preventDefault();
		}
		if (e.key === 'Enter' && !S.sel && S.kbd >= 0 && document.activeElement === canvas) select(G[S.kbd]);
		if (e.key === 'Escape') {
			if (S.drawerOpen) S.drawerOpen = 0;
			else if (S.zoom > 1.01) setZoom(1);
			else deselect();
		}
		if (S.sel && (e.key === '+' || e.key === '=')) setZoom(S.zoom * 1.3);
		if (S.sel && e.key === '-') setZoom(S.zoom / 1.3);
		if (S.sel && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
			S.spin.t += e.key === 'ArrowLeft' ? -0.6 : 0.6;
			S.lastDrag = S.t;
		}
	});
	ui.back.addEventListener('click', deselect);
	ui.zoomBtn.addEventListener('click', () => setZoom(S.zoom > 1.01 ? 1 : 2.4, {x: S.view.ndcX, y: S.view.ndcY + 0.12}));
	ui.hideBtn.addEventListener('click', () => ((S.hide = 1), log('tap')));
	ui.showBtn.addEventListener('click', () => ((S.hide = 0), log('tap')));
	ui.sizes.forEach((b, i) => b.addEventListener('click', () => chooseSize(i)));
	ui.add.addEventListener('click', addToCart);
	ui.cartBtn.addEventListener('click', () => (S.drawerOpen = S.drawerOpen ? 0 : 1));
	$('closeCart').addEventListener('click', () => (S.drawerOpen = 0));
	[...ui.tabs.children].forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.f)));
}

// ---------------------------------------------------------------- cuadro a cuadro
const tmpRack = new THREE.Vector3(), tmpShow = new THREE.Vector3();
function updateGarments(dt) {
	const t = S.t;
	const active = S.hover >= 0 ? S.hover : S.attract.i;
	const activeAmt = S.hover >= 0 ? 1 : 0.8;
	for (const g of G) {
		const out = S.filter !== 'todo' && g.cat !== S.filter;
		const isSel = g === S.sel;
		const hv = !S.sel && !out && active === g.i ? activeAmt : 0;
		const k = active >= 0 && !S.sel ? g.i - active : 0;
		const near = k !== 0 && Math.abs(k) <= 3;
		g.rot.t = hv ? lerp(g.baseRot, -0.1, hv) : out ? -1.5 : near && Math.abs(k) === 1 ? g.baseRot - 0.14 : g.baseRot;
		g.pull.t = hv * 0.47 - (out ? 0.1 : 0);
		g.off.t = near ? Math.sign(k) * 0.082 * Math.exp(-(Math.abs(k) - 1) / 1.3) : 0;
		g.rot.step(dt);
		g.pull.step(dt);
		g.off.step(dt);
		g.dim = damp(g.dim, out ? 0.2 : 1, 6, dt);

		const swing = REDUCE ? 0 : Math.sin(t * 1.15 + g.sway) * 0.012 + clamp(g.rot.vel * 0.012, -0.08, 0.08);
		tmpRack.set(g.baseX + g.off.v, RAIL_Y + g.pull.v * 0.04, g.pull.v);
		const onStage = isSel || (g === S.selPrev && S.selP > 0);
		// la prenda abierta sale del perchero: ya no le caen las sombras del foco del perchero
		// (si no, se ven manchas grises de las otras prendas y del gancho sobre la tela)
		const recv = !(onStage && S.selP > 0.5);
		if (g.front.receiveShadow !== recv) g.front.receiveShadow = g.back.receiveShadow = recv;
		if (onStage) {
			const e = ease(S.selP);
			const d = showcase(g, tmpShow);
			g.pivot.position.lerpVectors(tmpRack, tmpShow, e);
			g.pivot.position.y += Math.sin(Math.PI * e) * 0.12;
			g.pivot.rotation.set(0, lerp(g.rot.v, S.spin.v, e), swing * (1 - e));
			// cortina, halo y luz de producto siguen a la prenda
			dimmer.position.set(0, 0, -(d + 0.8));
			const hh = (d + 0.8) * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * 2.2;
			dimmer.scale.set(hh * cam.aspect, hh, 1);
			dimmer.material.opacity = 0.86 * e;
			_v.set(0, (g.top + g.bottom) / 2, 0).add(g.pivot.position);
			halo.position.copy(_v).addScaledVector(cam.getWorldDirection(_v2), 0.5);
			halo.scale.setScalar(g.H * 2.6);
			halo.material.opacity = 0.32 * e;
			// esquema de foto de producto alrededor de la prenda: principal suave arriba a la izquierda,
			// lateral rasante a la derecha (saca el tejido y los pliegues) y dos contornos por detrás
			// la ropa negra se ilumina más fuerte para que se lea la tela (como en foto de catálogo)
			const rig = [[prodLight, g.dark ? 3.4 : 1.5, -1.2, 1.4, 0.9], [prodFill, g.dark ? 1.6 : 1.5, 0.1, 0.25, 3], [prodSide, g.dark ? 2.6 : 0.9, 2.2, 0.35, -0.2], [prodRimL, 3.0, -1.6, 0.9, -1.6], [prodRimR, 2.6, 1.7, 0.7, -1.6]];
			for (const [l, I, x, y, z] of rig) {
				l.intensity = I * e;
				l.target.position.copy(_v);
				l.position.copy(_v).add(_v2.set(x, y, z).applyQuaternion(cam.quaternion));
			}
		} else {
			g.pivot.position.copy(tmpRack);
			g.pivot.rotation.set(0, g.rot.v, swing);
		}
		for (const m of g.mats) {
			m.color.setScalar(g.dim);
			if (m.sheenColor) m.sheenColor.copy((m.userData.sheen ||= m.sheenColor.clone())).multiplyScalar(g.dim);
		}
	}
	if (!S.sel && S.selP <= 0) {
		dimmer.material.opacity = 0;
		halo.material.opacity = 0;
		prodLight.intensity = prodSide.intensity = prodRimL.intensity = prodRimR.intensity = prodFill.intensity = 0;
	}
}

function updateDust(dt) {
	const t = S.t;
	const axis = beamDir, apex = key.position;
	for (let i = 0; i < DUST_N; i++) {
		const s = dustSeed.subarray(i * 4, i * 4 + 4);
		const y = ((s[1] * 3.2 + t * (0.03 + s[3] * 0.05)) % 3.2) + 0.05;
		const x = (s[0] - 0.5) * 3.4 + Math.sin(t * 0.3 + s[2] * 20) * 0.08;
		const z = (s[2] - 0.5) * 2.6 + 0.3 + Math.cos(t * 0.25 + s[0] * 20) * 0.08;
		dustPos[i * 3] = x;
		dustPos[i * 3 + 1] = y;
		dustPos[i * 3 + 2] = z;
		// más brillante dentro del haz de luz
		_v.set(x, y, z).sub(apex);
		const along = _v.dot(axis);
		const radial = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
		const inBeam = 1 - smooth(0.6, 1.05, radial / (Math.tan(key.angle) * along));
		const tw = 0.6 + 0.4 * Math.sin(t * 2 + s[3] * 30);
		const c = (0.06 + inBeam * 0.55) * tw * S.light;
		dustCol[i * 3] = dustCol[i * 3 + 1] = dustCol[i * 3 + 2] = c;
	}
	dustGeo.attributes.position.needsUpdate = true;
	dustGeo.attributes.color.needsUpdate = true;
}

function updateUI(dt) {
	scene.updateMatrixWorld();
	const H = innerHeight;
	const portrait = isPortrait();
	// etiqueta flotante de la prenda señalada
	const lab = S.hover >= 0 ? S.hover : -1;
	if (lab >= 0 && lab !== S.labelFor) {
		S.labelFor = lab;
		ui.label.querySelector('b').textContent = G[lab].nombre;
		ui.label.querySelector('span').textContent = '$' + G[lab].precio;
	}
	S.hoverAmt = damp(S.hoverAmt, lab >= 0 && !S.sel ? 1 : 0, 10, dt);
	if (S.labelFor >= 0) {
		const g = G[S.labelFor];
		const p = toScreen(_v.set(0, 0.1, 0).applyMatrix4(g.pivot.matrixWorld));
		ui.label.style.opacity = (S.hoverAmt * S.uiE).toFixed(3);
		p.x = clamp(p.x, 90, innerWidth - 90);
		p.y = Math.max(p.y, isPortrait() ? 170 : 175);
		ui.label.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - 8 - S.hoverAmt * 6).toFixed(1)}px) translate(-50%, -100%)`;
	}
	// ficha del producto
	S.panelE = damp(S.panelE, S.sel && S.selTarget ? 1 : 0, 9, dt);
	S.hideE = damp(S.hideE, S.sel && S.hide ? 1 : 0, 8, dt);
	const pe = S.panelE, he = S.hideE;
	const ph = ui.panel.offsetHeight + 30;
	ui.panel.style.opacity = (pe * (1 - he * 0.85)).toFixed(3);
	ui.panel.style.transform = portrait ? `translateY(${((1 - pe) * 60 + he * ph).toFixed(1)}px)` : `translate(${((1 - pe) * 40 + he * (ui.panel.offsetWidth + 40)).toFixed(1)}px, -50%)`;
	ui.panel.classList.toggle('on', pe > 0.5 && he < 0.5);
	const se = pe * he;
	ui.showBtn.style.opacity = se.toFixed(3);
	ui.showBtn.style.transform = `translate(-50%, ${((1 - se) * 16).toFixed(1)}px)`;
	ui.showBtn.classList.toggle('on', se > 0.5);
	ui.back.style.opacity = pe.toFixed(3);
	ui.back.classList.toggle('on', pe > 0.5);
	// lupa, pista de zoom y aviso de espalda sin foto
	ui.zoomBtn.style.opacity = pe.toFixed(3);
	ui.zoomBtn.classList.toggle('on', pe > 0.5);
	ui.zoomBtn.classList.toggle('in', S.zoom > 1.01);
	ui.zoomBtn.setAttribute('aria-label', S.zoom > 1.01 ? 'Alejar la prenda' : 'Acercar la prenda');
	const since = S.sel ? S.t - (S.selAt || 0) : 99;
	ui.zhint.style.opacity = (pe * smooth(0.9, 1.3, since) * (1 - smooth(4.5, 5.2, since)) * (S.zoom > 1.01 ? 0 : 1)).toFixed(3);
	const showingBack = S.sel && !S.sel.backIsPhoto && Math.cos(S.spin.v) < -0.25;
	S.backNoteE = damp(S.backNoteE || 0, showingBack ? 1 : 0, 8, dt);
	ui.backNote.style.opacity = (pe * S.backNoteE).toFixed(3);
	if (S.sizeNudge) {
		S.sizeNudge = Math.max(0, S.sizeNudge - dt * 2.5);
		$('sizes').style.transform = `translateX(${(Math.sin(S.sizeNudge * 30) * 6 * S.sizeNudge).toFixed(1)}px)`;
	}
	// textos y barra de arriba
	const rest = (1 - pe) * S.uiE;
	ui.hint.style.opacity = (rest * (S.hover >= 0 ? 0.35 : 1)).toFixed(3);
	ui.tabs.style.opacity = rest.toFixed(3);
	ui.tabs.style.pointerEvents = rest > 0.5 ? 'auto' : 'none';
	ui.top.style.opacity = S.uiE.toFixed(3);
	// carrito
	S.drawerE = damp(S.drawerE, S.drawerOpen, 8, dt);
	ui.drawer.style.transform = `translateX(${((1 - S.drawerE) * 105).toFixed(2)}%)`;
	S.badge.step(dt);
	ui.badge.style.transform = `scale(${Math.max(0, S.badge.v).toFixed(3)})`;
	// vuelo al carrito
	if (S.fly) {
		const f = S.fly;
		f.p = Math.min(1, f.p + dt / 0.85);
		const e = ease(f.p);
		const cr = ui.cartBtn.getBoundingClientRect();
		const tx = cr.left + cr.width / 2, ty = cr.top + cr.height / 2;
		const cx = lerp(f.from.x, tx, 0.5), cy = Math.min(f.from.y, ty) - H * 0.12;
		const x = (1 - e) * (1 - e) * f.from.x + 2 * (1 - e) * e * cx + e * e * tx;
		const y = (1 - e) * (1 - e) * f.from.y + 2 * (1 - e) * e * cy + e * e * ty;
		const h = lerp(f.from.h * 0.9, 22, easeOut(f.p));
		const w = h * f.g.aspect;
		ui.fly.style.width = w.toFixed(1) + 'px';
		ui.fly.style.opacity = (f.p < 0.08 ? f.p / 0.08 : f.p > 0.9 ? (1 - f.p) / 0.1 : 1).toFixed(3);
		ui.fly.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(y - h / 2).toFixed(1)}px) rotate(${(e * -16).toFixed(1)}deg)`;
		if (f.p >= 1) {
			S.fly = null;
			ui.fly.style.opacity = 0;
			S.badge.v = 1.9;
			S.badge.vel = 0;
			log('cart');
			S.afterFly = S.t + 0.35;
		}
	}
	if (S.afterFly && S.t >= S.afterFly) {
		S.afterFly = 0;
		deselect();
		S.drawerOpen = 1;
	}
	canvas.classList.toggle('can-pick', !S.sel && S.hover >= 0);
}

function updateHover() {
	if (S.sel || S.drawerOpen || !G.length) {
		S.hover = -1;
		return;
	}
	if (!S.pointerIn) {
		S.hover = S.kbd;
		return;
	}
	S.kbd = -1;
	const g = pickAt(S.pointer);
	const h = g ? g.i : -1;
	if (h !== S.hover && h >= 0) log('tick');
	S.hover = h;
}

function updateAttract(dt) {
	const a = S.attract;
	if (VIDEO || REDUCE || S.sel || S.hover >= 0 || S.t - S.lastInput < 3 || !G.length) {
		a.i = -1;
		a.next = Math.max(a.next, S.t + 1.2);
		return;
	}
	if (a.i >= 0 && S.t > a.until) {
		a.i = -1;
		a.next = S.t + 0.9;
	}
	if (a.i < 0 && S.t > a.next) {
		const order = [2, 8, 5, 0, 10, 3, 7, 1, 11, 6, 4, 9];
		let tries = 0;
		do {
			a.i = order[a.k++ % order.length] % G.length;
		} while (S.filter !== 'todo' && G[a.i].cat !== S.filter && ++tries < 12);
		a.until = S.t + 1.5;
	}
}

function updateScene(dt) {
	// cámara
	const target = S.camOverride || overview();
	for (const k of ['lookX', 'lookY', 'dist', 'elev', 'yaw']) S.cam[k] = VIDEO ? target[k] : damp(S.cam[k], target[k], 4, dt);
	if (FINE) {
		S.parallax.x = damp(S.parallax.x, S.pointerIn && !S.sel ? S.pointer.x : 0, 2.5, dt);
		S.parallax.y = damp(S.parallax.y, S.pointerIn && !S.sel ? S.pointer.y : 0, 2.5, dt);
	}
	placeCamera(S.cam);
	cam.updateMatrixWorld();
	// selección
	const prevP = S.selP;
	S.selP = clamp(S.selP + (S.selTarget ? dt : -dt) / 0.95, 0, 1);
	if (S.sel) S.selPrev = S.sel;
	if (!S.selTarget && S.sel && S.selP <= 0) S.sel = null;
	if (!S.selTarget && prevP > 0 && S.selP <= 0) S.selPrev = null;
	// zoom y paneo suaves
	S.zoomV = damp(S.zoomV, S.zoom, 9, dt);
	S.panV.x = damp(S.panV.x, S.pan.x, 9, dt);
	S.panV.y = damp(S.panV.y, S.pan.y, 9, dt);
	// inercia del giro: sigue y frena como una prenda real colgada
	if (S.fling) {
		S.spin.t += S.fling * dt;
		S.fling *= Math.exp(-2.6 * dt);
		S.lastDrag = S.t;
		if (Math.abs(S.fling) < 0.05) S.fling = 0;
	}
	if (S.sel && S.selTarget) {
		const auto = !VIDEO && !REDUCE && S.t - S.lastDrag > 1.6 && S.selP >= 1 && S.zoom <= 1.01;
		if (auto) S.spin.t -= dt * 0.75;
		if (!VIDEO && S.selP < 1 && S.t - S.lastDrag > 1) S.spin.t = damp(S.spin.t, 0, 3, dt);
	}
	S.spin.step(dt);
	// luces
	key.intensity = KEY_I * S.light;
	rim.intensity = RIM_I * S.light;
	rim2.intensity = RIM2_I * S.light;
	side.intensity = SIDE_I * S.light;
	backLight.intensity = BACK_I * S.light * (1 - 0.5 * ease(S.selP));
	hemi.intensity = HEMI_I * (0.25 + 0.75 * S.light);
	beam.material.uniforms.uO.value = 0.075 * S.light * (1 - 0.6 * ease(S.selP));
}

function step(dt, draw = true) {
	S.t += dt;
	if (VIDEO) direct(S.t);
	updateScene(dt);
	updateHover();
	updateAttract(dt);
	updateGarments(dt);
	updateDust(dt);
	updateUI(dt);
	music.step(dt);
	if (draw) renderer.render(scene, cam);
}

// ---------------------------------------------------------------- guion del video
// Todo depende solo del tiempo, así cada cuadro sale igual cada vez que se renderiza.
const V = {fired: new Set(), touch: {x: 0, y: 0, o: 0, down: 0}, ripple: null};
function once(name, t, now, fn) {
	if (now >= t && !V.fired.has(name)) {
		V.fired.add(name);
		fn();
	}
}
function garmentPx(i) {
	const g = G[i];
	_v.set(g.baseX, RAIL_Y - NECK - g.H * 0.42, 0.06);
	return toScreen(_v);
}
function elPx(el) {
	const r = el.getBoundingClientRect();
	return {x: r.left + r.width / 2, y: r.top + r.height / 2};
}
function tap(p) {
	V.ripple = {x: p.x, y: p.y, t: S.t};
	log('tap');
}
const HERO_I = () => Math.max(0, G.findIndex((g) => g.slug === HERO));
function direct(t) {
	const ov = overview();
	// 1) se prende la luz y la cámara se aleja del perchero
	// parpadeo de foco al prenderse
	const L = t < 0.35 ? 0 : t < 0.42 ? 0.9 : t < 0.55 ? 0.05 : t < 0.62 ? 1 : t < 0.74 ? 0.3 : t < 1.1 ? lerp(0.3, 1, (t - 0.74) / 0.36) : 1;
	S.light = L;
	S.uiE = smooth(2.5, 3.1, t);
	const ie = smooth(0.75, 1.15, t) * (1 - smooth(2.4, 2.8, t));
	ui.intro.style.display = 'block';
	ui.intro.style.opacity = ie.toFixed(3);
	ui.intro.style.transform = `translateY(${((1 - smooth(0.75, 1.4, t)) * 14).toFixed(1)}px)`;
	const close = {lookX: -0.12, lookY: 1.0, dist: 2.5, elev: 0.0, yaw: 0.32};
	const scrub = {lookX: 0, lookY: 0.98, dist: ov.dist * 0.82, elev: 0.06, yaw: 0};
	let c;
	if (t < 3.0) c = mixCam(close, ov, ease(smooth(0.2, 3.0, t)));
	else if (t < 13.4) c = mixCam(ov, scrub, ease(smooth(3.0, 4.2, t)));
	else c = mixCam(scrub, ov, ease(smooth(13.4, 14.8, t)));
	if (t > 3.0 && t < 6.6 && V.touch.o > 0) c.lookX = lerp(c.lookX, (V.touch.x / innerWidth - 0.5) * 0.22, smooth(3.0, 4.2, t) * (1 - smooth(5.6, 6.6, t)));
	S.camOverride = c;

	// 2) el dedo recorre el perchero y las prendas se voltean
	const hi = HERO_I();
	const T = V.touch;
	T.o = smooth(2.75, 3.0, t) * (1 - smooth(6.25, 6.55, t)) + smooth(10.0, 10.25, t) * (1 - smooth(12.3, 12.6, t));
	if (t < 6.6) {
		const a = garmentPx(0), b = garmentPx(G.length - 1), h = garmentPx(hi);
		if (t < 3.2) Object.assign(T, {x: a.x, y: a.y});
		else if (t < 5.0) {
			const e = ease(smooth(3.2, 5.0, t));
			T.x = lerp(a.x, b.x, e);
			T.y = lerp(a.y, b.y, e) + Math.sin(e * Math.PI) * 10;
		} else {
			const e = ease(smooth(5.15, 5.95, t));
			T.x = lerp(b.x, h.x, e);
			T.y = lerp(b.y, h.y, e);
		}
		T.down = t > 3.05 && t < 6.05 ? 1 : 0;
	}
	once('tapStart', 3.05, t, () => tap(T));
	once('swipe', 3.2, t, () => log('swipe'));
	S.pointerIn = T.down > 0 && !S.sel;
	if (T.down) setPointer(T.x, T.y);
	once('open', 6.05, t, () => {
		S.pointerIn = false;
		tap(T);
		select(G[hi]);
	});
	// 3) vista de producto: gira 360° para ver la espalda
	if (S.sel) {
		const e1 = ease(smooth(6.1, 7.1, t));
		const e2 = ease(smooth(7.2, 9.9, t));
		S.spin.t = lerp(G[hi].baseRot, 0, e1) - e2 * Math.PI * 2;
	}
	// 4) talla y carrito
	if (t >= 10.0 && t < 12.6) {
		const sz = elPx(ui.sizes[2]), add = elPx(ui.add);
		const start = {x: innerWidth * 0.72, y: innerHeight * 0.62};
		if (t < 10.7) {
			const e = ease(smooth(10.0, 10.6, t));
			T.x = lerp(start.x, sz.x, e);
			T.y = lerp(start.y, sz.y, e);
		} else {
			const e = ease(smooth(11.05, 11.65, t));
			T.x = lerp(sz.x, add.x, e);
			T.y = lerp(sz.y, add.y, e);
		}
		T.down = (t > 10.7 && t < 10.85) || (t > 11.8 && t < 11.95) ? 1 : 0;
	}
	once('size', 10.72, t, () => {
		tap(T);
		chooseSize(2);
	});
	once('add', 11.82, t, () => {
		tap(T);
		addToCart();
	});
	// 5) el carrito abierto y el cierre con el logo
	once('closeCart', 15.0, t, () => (S.drawerOpen = 0));
	const oe = smooth(15.1, 15.7, t);
	ui.outro.style.display = 'flex';
	ui.outro.style.opacity = oe.toFixed(3);
	ui.outro.querySelector('img').style.transform = `scale(${(0.94 + 0.06 * easeOut(oe)).toFixed(3)})`;

	// dedo y onda
	ui.touch.style.opacity = (T.o * 0.95).toFixed(3);
	ui.touch.style.transform = `translate(${T.x.toFixed(1)}px, ${T.y.toFixed(1)}px) scale(${(T.down ? 0.86 : 1).toFixed(3)})`;
	if (V.ripple) {
		const p = (t - V.ripple.t) / 0.5;
		ui.ripple.style.opacity = p < 1 ? (1 - p).toFixed(3) : 0;
		ui.ripple.style.transform = `translate(${V.ripple.x.toFixed(1)}px, ${V.ripple.y.toFixed(1)}px) scale(${(1 + p * 1.4).toFixed(3)})`;
	}
}
function mixCam(a, b, e) {
	const o = {};
	for (const k in a) o[k] = lerp(a[k], b[k], e);
	return o;
}
const VIDEO_SECONDS = 17;

// ---------------------------------------------------------------- arranque
const ready = (async () => {
	const [tex] = await Promise.all([cementP, buildGarments()]);
	applyCement(tex);
	// el video espera las texturas completas; la página no: las va cambiando mientras ya se usa
	if (VIDEO) await upgradeGarments();
	else setTimeout(upgradeGarments, 200);
	renderCart();
	music.prefetch();
	ui.loader.classList.add('out');
	setTimeout(() => (ui.loader.style.display = 'none'), 700);
	if (VIDEO) {
		ui.loader.style.display = 'none';
		renderer.compile(scene, cam);
	}
})();
ready.catch((e) => {
	console.error(e);
	ui.loader.insertAdjacentHTML('beforeend', '<p class="err">No se pudieron cargar las prendas. Recarga la página.</p>');
});

if (VIDEO) {
	window.HA = {
		ready,
		fps: 30,
		seconds: VIDEO_SECONDS,
		// avanza n cuadros; solo dibuja el último
		step: (n = 1) => {
			for (let i = 0; i < n; i++) step(1 / 30, i === n - 1);
			return S.t;
		},
		events: () => S.events,
		// para revisar el zoom en capturas: HA.zoom(2.4, {x, y}) con x, y en -1..1 de la pantalla
		zoom: (z, ndc) => setZoom(z, ndc),
		open: (slug) => select(G.find((g) => g.slug === slug)),
	};
} else {
	let last = performance.now();
	// calidad automática: cada 2 s mira cuánto tarda un cuadro; si el equipo no alcanza 45 fps baja la
	// resolución (hasta 1×), y si le sobra la sube otra vez. Así no se traba en celulares sencillos.
	let qAcc = 0, qN = 0;
	const adaptQuality = (raw) => {
		qAcc += raw;
		qN++;
		if (qAcc < 2) return;
		const ms = (qAcc / qN) * 1000;
		qAcc = qN = 0;
		const next = ms > 22 ? Math.max(1, dpr - 0.25) : ms < 13 ? Math.min(DPR_MAX, dpr + 0.25) : dpr;
		if (next !== dpr) {
			dpr = next;
			renderer.setPixelRatio(dpr);
		}
	};
	const loop = (now) => {
		const raw = (now - last) / 1000;
		const dt = Math.min(0.05, raw);
		last = now;
		if (G.length) {
			step(dt);
			if (raw < 0.5) adaptQuality(raw); // una pausa larga (cambio de pestaña) no cuenta
		}
		requestAnimationFrame(loop);
	};
	ready.then(() => requestAnimationFrame(loop));
}
