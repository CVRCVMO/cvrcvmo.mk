// Vista sin 3D del perchero (Hustler's Ambition).
// Se usa cuando el navegador no tiene WebGL 2, cuando el celular pierde el 3D por falta de memoria,
// o con ?sin3d. Mismas prendas, fotos, categorías, tallas, carrito y compra por mensaje.
import {CATALOGO, LINEA, ESPALDA_FOTO} from './datos.js';

const $ = (id) => document.getElementById(id);

export async function start() {
	document.documentElement.classList.add('sin3d');
	const loader = $('loader');
	const meta = await (await fetch('prendas/prendas.json')).json().catch(() => []);
	const items = meta.map((m) => ({...m, ...(CATALOGO[m.slug] || {nombre: m.slug, precio: 550}), cat: m.tipo === 'playera' ? 'playera' : 'abrigo'}));

	// ---------- cuadrícula
	const grid = document.createElement('main');
	grid.className = 'grid2d';
	grid.setAttribute('aria-label', 'Prendas');
	items.forEach((it) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'card2d';
		b.dataset.cat = it.cat;
		b.innerHTML = `<span class="ph"><img alt="" loading="lazy" decoding="async"></span><b></b><span class="pr"></span>`;
		const img = b.querySelector('img');
		// primero la foto ligera, luego la completa
		img.src = `prendas/${it.slug}-frente-s.webp`;
		img.alt = `${it.nombre} · ${LINEA[it.tipo]}`;
		b.querySelector('b').textContent = it.nombre;
		b.querySelector('.pr').textContent = '$' + it.precio;
		b.addEventListener('click', () => open(it));
		grid.appendChild(b);
	});
	document.body.appendChild(grid);

	// ---------- filtros
	const tabs = [...$('tabs').children];
	tabs.forEach((t) =>
		t.addEventListener('click', () => {
			tabs.forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
			grid.querySelectorAll('.card2d').forEach((c) => (c.hidden = t.dataset.f !== 'todo' && c.dataset.cat !== t.dataset.f));
		}),
	);

	// ---------- vista de una prenda
	const view = document.createElement('div');
	view.className = 'view2d';
	view.innerHTML = `<img alt=""><div class="flip2d"><button type="button" data-s="frente" aria-pressed="true">Frente</button><button type="button" data-s="espalda" aria-pressed="false">Espalda</button></div><p class="note2d"></p>`;
	document.body.appendChild(view);
	const vImg = view.querySelector('img');
	const vNote = view.querySelector('.note2d');
	const flips = [...view.querySelectorAll('.flip2d button')];
	const panel = $('panel');
	const backBtn = $('backBtn');
	const sizes = [...$('sizes').children];
	let cur = null, size = null;
	const side = (s) => {
		flips.forEach((f) => f.setAttribute('aria-pressed', String(f.dataset.s === s)));
		vImg.src = `prendas/${cur.slug}-${s}.webp`;
		vNote.textContent = s === 'espalda' && !ESPALDA_FOTO.has(cur.slug) ? 'Espalda ilustrativa · sin foto todavía' : '';
	};
	flips.forEach((f) => f.addEventListener('click', () => side(f.dataset.s)));
	function open(it) {
		cur = it;
		size = null;
		$('pKicker').textContent = it.tipo === 'playera' ? 'Nuevo drop · Boxy fit' : 'Nuevo drop';
		$('pName').textContent = it.nombre;
		$('pLine').textContent = it.extra ? `${LINEA[it.tipo]} · ${it.extra}` : LINEA[it.tipo];
		$('pPrice').textContent = '$' + it.precio;
		$('pSizeTxt').textContent = 'Elige una';
		sizes.forEach((b) => b.setAttribute('aria-pressed', 'false'));
		vImg.alt = `${it.nombre} · ${LINEA[it.tipo]}`;
		side('frente');
		document.documentElement.classList.add('open2d');
	}
	function close() {
		cur = null;
		document.documentElement.classList.remove('open2d');
	}
	backBtn.addEventListener('click', close);
	sizes.forEach((b) =>
		b.addEventListener('click', () => {
			size = b.textContent;
			sizes.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
			$('pSizeTxt').textContent = 'Talla ' + size;
		}),
	);

	// ---------- carrito (mismo formato que el 3D)
	const cart = [];
	const drawer = $('drawer');
	let drawerOn = false;
	const setDrawer = (on) => {
		drawerOn = on;
		drawer.style.transform = on ? 'translateX(0)' : 'translateX(105%)';
	};
	$('cartBtn').addEventListener('click', () => setDrawer(!drawerOn));
	$('closeCart').addEventListener('click', () => setDrawer(false));
	function render() {
		const list = $('items');
		list.innerHTML = cart.length ? '' : '<p class="empty">Todavía no agregas nada.</p>';
		cart.forEach((it, i) => {
			const row = document.createElement('div');
			row.className = 'item';
			row.innerHTML = `<img alt="" src="prendas/${it.slug}-frente-s.webp"><div><b></b><small></small><br><button class="x" type="button">Quitar</button></div><span class="p"></span>`;
			row.querySelector('b').textContent = it.nombre;
			row.querySelector('small').textContent = `${LINEA[it.tipo]} · Talla ${it.talla}`;
			row.querySelector('.p').textContent = '$' + it.precio;
			row.querySelector('.x').addEventListener('click', () => {
				cart.splice(i, 1);
				render();
			});
			list.appendChild(row);
		});
		$('total').textContent = '$' + cart.reduce((s, it) => s + it.precio, 0) + ' MXN';
		const badge = $('badge');
		badge.textContent = cart.length;
		badge.style.transform = cart.length ? 'scale(1)' : 'scale(0)';
	}
	$('addBtn').addEventListener('click', () => {
		if (!cur) return;
		if (!size) {
			$('pSizeTxt').textContent = 'Elige tu talla ↓';
			return;
		}
		cart.push({slug: cur.slug, nombre: cur.nombre, tipo: cur.tipo, precio: cur.precio, talla: size});
		render();
		close();
		setDrawer(true);
	});
	render();
	addEventListener('keydown', (e) => e.key === 'Escape' && (drawerOn ? setDrawer(false) : close()));

	loader.classList.add('out');
	setTimeout(() => (loader.style.display = 'none'), 600);
}
