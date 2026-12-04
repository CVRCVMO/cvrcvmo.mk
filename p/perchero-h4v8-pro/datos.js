// Datos de las prendas de Hustler's Ambition (los mismos de la versión actual del perchero).
// Los usan el perchero 3D (app.js) y la vista sin 3D (respaldo.js).
export const CATALOGO = {
	'naci-pa-ganar': {nombre: 'Naci Pa Ganar', precio: 650},
	'only-cash': {nombre: 'Only Cash', precio: 550},
	'2pac': {nombre: '2Pac', extra: 'All Eyez On Me', precio: 650},
	'santa-grifa': {nombre: 'Santa Grifa', precio: 550},
	'snoop-dogg': {nombre: 'Snoop Dogg', precio: 650},
	sayonara: {nombre: 'Sayonara', precio: 550},
	tyga: {nombre: 'Tyga', precio: 550},
	'good-am': {nombre: 'GO:OD AM', extra: 'Mac Miller', precio: 550},
	'el-vicio-y-la-fama': {nombre: 'El Vicio y La Fama', precio: 650},
	'charles-ans': {nombre: 'Charles Ans', precio: 550},
	grillz: {nombre: 'Grillz', precio: 550},
	'dont-be-dumb': {nombre: 'Dont Be Dumb', extra: 'A$AP Rocky', precio: 550},
};
// canción de cada prenda: a = artista(s), t = canción. Suena sola al abrir la prenda (adelanto oficial de 30 s;
// se busca primero en Apple Music y si no, en Deezer). La página no guarda ningún audio.
export const MUSICA = {
	'naci-pa-ganar': {a: ['Faruz Feet'], t: "Nací Pa' Ganar"},
	'only-cash': {a: ['Wu-Tang Clan'], t: 'C.R.E.A.M.'},
	'2pac': {a: ['2Pac'], t: 'Do For Love'},
	'santa-grifa': {a: ['Santa Grifa'], t: 'Mi Propio Infierno'},
	'snoop-dogg': {a: ['Snoop Dogg'], t: "Drop It Like It's Hot"},
	sayonara: null, // falta saber de qué artista es
	tyga: {a: ['Tyga', 'Justin Bieber'], t: 'Wait For A Minute'},
	'good-am': {a: ['Mac Miller'], t: 'Weekend'},
	'el-vicio-y-la-fama': {a: ['Gera MX'], t: 'Panteones y Calacas'},
	'charles-ans': {a: ['Charles Ans'], t: 'Si Nunca Va a Amanecer'},
	grillz: {a: ['Nelly'], t: 'Grillz'},
	'dont-be-dumb': {a: ['A$AP Rocky'], t: 'Stay Here 4 Life'},
};
export const LINEA = {playera: 'Playera boxy fit', hoodie: 'Hoodie', sudadera: 'Sudadera'};
// espaldas que son foto real; las demás son una espalda lisa del color de la tela (no hay foto todavía)
export const ESPALDA_FOTO = new Set(['2pac']);
