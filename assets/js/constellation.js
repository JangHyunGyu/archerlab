/* ═══════════════════════════════════════════════════════
   ArcherLab — HiDPI Sagittarius Night Sky  ★  PixiJS 8.x
   Sculptural Bow & Arrow, 4-Point Diffraction Stars, Nebula Glow
   ═══════════════════════════════════════════════════════ */

(function () {
	"use strict";

	if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

	/* ══════════════════════════════════════════
	   1. 궁수자리 성도 좌표 (Sky-stage 정규화 0..1)
	   ══════════════════════════════════════════ */

	var STARS = [
		{ x: 0.84, y: 0.24, s: 1.05, b: 1.0,  c: 0xf7e1b0 }, /* 0: Alnasl (화살촉 · Sgr A* 방향) */
		{ x: 0.62, y: 0.45, s: 0.85, b: 0.92, c: 0xe7bc6c }, /* 1: Kaus Media (활 중앙) */
		{ x: 0.50, y: 0.14, s: 0.9,  b: 0.94, c: 0xf2d399 }, /* 2: Kaus Borealis (활 윗끝) */
		{ x: 0.63, y: 0.86, s: 1.15, b: 1.0,  c: 0xfff3d4 }, /* 3: Kaus Australis (활 아랫끝 · 최휘성) */
		{ x: 0.43, y: 0.54, s: 0.72, b: 0.84, c: 0xe7bc6c }, /* 4: Phi Sgr (화살대) */
		{ x: 0.27, y: 0.36, s: 1.02, b: 0.96, c: 0xf0deb8 }, /* 5: Nunki (백금색 거성) */
		{ x: 0.38, y: 0.84, s: 0.8,  b: 0.86, c: 0xdfb66b }, /* 6: Ascella (어깨) */
		{ x: 0.19, y: 0.66, s: 0.78, b: 0.84, c: 0xe6d3ad }, /* 7: Tau Sgr (화살 깃 · 시위) */
	];

	var TEAPOT_LINES = [
		[2, 4], [4, 5], [5, 7], [4, 6], [6, 3], [7, 6],
	];

	var isMobile = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
	var BG_COUNT = isMobile ? 90 : 180;

	var bgStars = [];
	function genBg() {
		var palette = [0xfff5e0, 0xe8d4ae, 0xf2d399, 0xd4a657, 0xf7e1b0, 0xeddcc0];
		for (var i = 0; i < BG_COUNT; i++) {
			var bright = i % 10 === 0;
			bgStars.push({
				x: Math.random(),
				y: Math.random(),
				s: bright ? (1.35 + Math.random() * 0.45) : (0.45 + Math.random() * 1.05),
				b: bright ? (0.65 + Math.random() * 0.3) : (0.16 + Math.random() * 0.42),
				depth: (i % 3 === 0) ? 0.06 : ((i % 3 === 1) ? 0.12 : 0.18),
				ts: Math.random() * 0.0024 + 0.0008,
				to: Math.random() * Math.PI * 2,
				flare: bright,
				color: palette[i % palette.length],
			});
		}
	}

	var shootingStars = [];
	var ssTimer = 0;
	var ssInterval = 180;

	function spawnSS(w, h, originX, originY, boost) {
		if (!boost && shootingStars.length >= 2) return;
		if (shootingStars.length >= 4) return;
		var angle = -0.34 + (Math.random() - 0.5) * 0.14;
		var speed = boost ? (11 + Math.random() * 4) : (7 + Math.random() * 4);
		shootingStars.push({
			x: typeof originX === "number" ? originX : w * (0.08 + Math.random() * 0.4),
			y: typeof originY === "number" ? originY : h * (0.14 + Math.random() * 0.28),
			vx: Math.cos(angle) * speed,
			vy: Math.sin(angle) * speed,
			life: 1.0,
			decay: boost ? 0.014 : (0.011 + Math.random() * 0.008),
			width: boost ? 2.1 : 1.5,
		});
	}

	/* ══════════════════════════════════════════
	   2. 상태 & 하늘 영역 매핑
	   ══════════════════════════════════════════ */
	var app = null;
	var W = window.innerWidth;
	var H = window.innerHeight;
	var mx = 0.5, my = 0.5, tmx = 0.5, tmy = 0.5;
	var scrollY = 0;
	var skyStageEl = null;
	var headerEl = null;

	/* 스크롤 이동분을 뺀 하늘 영역. 레이아웃을 읽으므로 크기가 바뀔 때만 호출 */
	function measureSkyBox(w, h) {
		var topOffset = headerEl ? headerEl.offsetHeight : 68;
		var stageH = skyStageEl ? skyStageEl.offsetHeight : Math.max(130, Math.min(216, h * 0.21));
		var spanW = w >= 900 ? Math.min(w * 0.52, 660) : (w >= 560 ? Math.min(w * 0.72, 500) : w * 0.86);
		var padY = stageH * 0.09;
		return { left: (w - spanW) * 0.5, top: topOffset + padY, width: spanW, height: Math.max(82, stageH - padY * 2) };
	}

	/* ══════════════════════════════════════════
	   3. HiDPI 텍스처 (성운 + 4각 회절 별)
	   ══════════════════════════════════════════ */

	function makeNebulaTex(sz) {
		var c = document.createElement("canvas");
		c.width = c.height = sz;
		var g = c.getContext("2d");
		var h = sz / 2;
		var gr = g.createRadialGradient(h, h, 0, h, h, h);
		gr.addColorStop(0, "rgba(255,255,255,0.85)");
		gr.addColorStop(0.28, "rgba(255,255,255,0.42)");
		gr.addColorStop(0.62, "rgba(255,255,255,0.10)");
		gr.addColorStop(1, "rgba(255,255,255,0)");
		g.fillStyle = gr;
		g.fillRect(0, 0, sz, sz);
		return PIXI.Texture.from(c);
	}

	function makeStarFlareTex(sz) {
		var c = document.createElement("canvas");
		c.width = c.height = sz;
		var g = c.getContext("2d");
		var h = sz / 2;

		/* 부드러운 중심 광원 헤일로 */
		var gr = g.createRadialGradient(h, h, 0, h, h, h * 0.72);
		gr.addColorStop(0, "rgba(255,255,255,1)");
		gr.addColorStop(0.14, "rgba(255,252,240,0.78)");
		gr.addColorStop(0.36, "rgba(255,240,205,0.22)");
		gr.addColorStop(1, "rgba(255,240,205,0)");
		g.fillStyle = gr;
		g.fillRect(0, 0, sz, sz);

		/* 가늘고 날카로운 4각 광학 회절 스파이크 */
		var drawSpike = function (horizontal) {
			var lg = horizontal
				? g.createLinearGradient(0, h, sz, h)
				: g.createLinearGradient(h, 0, h, sz);
			lg.addColorStop(0, "rgba(255,255,255,0)");
			lg.addColorStop(0.35, "rgba(255,255,255,0.35)");
			lg.addColorStop(0.5, "rgba(255,255,255,0.98)");
			lg.addColorStop(0.65, "rgba(255,255,255,0.35)");
			lg.addColorStop(1, "rgba(255,255,255,0)");
			g.fillStyle = lg;
			g.beginPath();
			if (horizontal) {
				g.moveTo(sz * 0.04, h);
				g.lineTo(h, h - sz * 0.022);
				g.lineTo(sz * 0.96, h);
				g.lineTo(h, h + sz * 0.022);
			} else {
				g.moveTo(h, sz * 0.04);
				g.lineTo(h - sz * 0.022, h);
				g.lineTo(h, sz * 0.96);
				g.lineTo(h + sz * 0.022, h);
			}
			g.closePath();
			g.fill();
		};
		drawSpike(true);
		drawSpike(false);

		return PIXI.Texture.from(c);
	}

	/* ══════════════════════════════════════════
	   4. 미리 그려 두는 도형 텍스처
	   매 프레임 도형을 다시 만들지 않고 위치·투명도만 바꾸기 위한 준비
	   ══════════════════════════════════════════ */

	function hexColor(c) {
		return "#" + ("000000" + c.toString(16)).slice(-6);
	}

	function makeCanvas(w, h) {
		var c = document.createElement("canvas");
		c.width = Math.max(1, Math.ceil(w));
		c.height = Math.max(1, Math.ceil(h));
		return c;
	}

	/* 배경 별 전체를 아틀라스 한 장에 배치 -> 별마다 프레임만 다른 텍스처 반환 */
	function makeBgStarTextures(scale) {
		var cell = Math.ceil(14 * scale);
		var cols = Math.ceil(Math.sqrt(bgStars.length));
		var c = makeCanvas(cols * cell, Math.ceil(bgStars.length / cols) * cell);
		var g = c.getContext("2d");
		bgStars.forEach(function (bs, i) {
			var color = hexColor(bs.color);
			g.setTransform(scale, 0, 0, scale, (i % cols + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell);
			g.fillStyle = color;
			g.globalAlpha = 1;
			g.beginPath();
			g.arc(0, 0, bs.s, 0, Math.PI * 2);
			g.fill();
			if (bs.flare) {
				var fl = bs.s * 3.0;
				g.strokeStyle = color;
				g.globalAlpha = 0.42;
				g.lineWidth = 0.65;
				g.beginPath();
				g.moveTo(-fl, 0);
				g.lineTo(fl, 0);
				g.moveTo(0, -fl);
				g.lineTo(0, fl);
				g.stroke();
			}
		});
		var source = PIXI.Texture.from(c).source;
		return bgStars.map(function (_, i) {
			return new PIXI.Texture({
				source: source,
				frame: new PIXI.Rectangle((i % cols) * cell, Math.floor(i / cols) * cell, cell, cell),
			});
		});
	}

	/* 원 여러 겹 텍스처. discs: [{ r, color, alpha }] */
	function makeDiscTex(discs, scale) {
		var half = 1 + Math.max.apply(null, discs.map(function (d) { return d.r; }));
		var c = makeCanvas(half * 2 * scale, half * 2 * scale);
		var g = c.getContext("2d");
		g.setTransform(scale, 0, 0, scale, c.width / 2, c.height / 2);
		discs.forEach(function (d) {
			g.globalAlpha = d.alpha;
			g.fillStyle = hexColor(d.color);
			g.beginPath();
			g.arc(0, 0, d.r, 0, Math.PI * 2);
			g.fill();
		});
		return PIXI.Texture.from(c);
	}

	/* 위아래 1텍셀을 비운 선 텍스처. 안티앨리어싱 없는 캔버스에서도 유성 가장자리를 부드럽게 유지 */
	function makeLineTex() {
		var c = makeCanvas(1, 4);
		var g = c.getContext("2d");
		g.fillStyle = "#fff";
		g.fillRect(0, 1, 1, 2);
		return PIXI.Texture.from(c);
	}

	/* 궁수자리 선화: 활 + 시위 + 화살 + 주전자. 원점은 하늘 영역의 좌상단 */
	function drawConstellation(g, box) {
		var pts = STARS.map(function (st) {
			return { x: st.x * box.width, y: st.y * box.height };
		});
		var stroke = function (color, alpha, width) {
			g.strokeStyle = hexColor(color);
			g.globalAlpha = alpha;
			g.lineWidth = width;
			g.stroke();
		};
		var line = function () {
			g.beginPath();
			for (var i = 0; i < arguments.length; i += 2) {
				if (i === 0) g.moveTo(arguments[i], arguments[i + 1]);
				else g.lineTo(arguments[i], arguments[i + 1]);
			}
		};

		/* 0) 앤틱 아스트롤라베 천구 호 (은은한 세피아 브라스 세선) */
		g.beginPath();
		g.arc(box.width * 0.52, box.height * 0.52, Math.min(box.width * 0.44, box.height * 0.68), 0, Math.PI * 2);
		stroke(0xd4a657, 0.14, 0.85);

		/* 1) 주전자 보조 별자리선 (은은한 앤틱 양피지 골드) */
		TEAPOT_LINES.forEach(function (pair) {
			line(pts[pair[0]].x, pts[pair[0]].y, pts[pair[1]].x, pts[pair[1]].y);
			stroke(0xdfd0b4, 0.24, 0.9);
		});

		/* 2) 팽팽하게 당겨진 시위 (Kaus Borealis -> Tau Sgr -> Kaus Australis) */
		line(pts[2].x, pts[2].y, pts[7].x, pts[7].y, pts[3].x, pts[3].y);
		stroke(0xf7e3b5, 0.36, 1.05);

		/* 3) 유려한 황금빛 궁수자리 활 호 (2차 베지에가 Kaus Media를 정확히 통과하도록 제어점 역산) */
		g.beginPath();
		g.moveTo(pts[2].x, pts[2].y);
		g.quadraticCurveTo(
			2 * pts[1].x - 0.5 * (pts[2].x + pts[3].x),
			2 * pts[1].y - 0.5 * (pts[2].y + pts[3].y),
			pts[3].x, pts[3].y
		);
		stroke(0xe7bc6c, 0.2, 5.5);
		stroke(0xfae3af, 0.78, 1.85);

		/* 4) 하늘을 겨눈 빛나는 화살 (Tau Sgr -> Alnasl + 연장 화살촉) */
		var adx = pts[0].x - pts[7].x;
		var ady = pts[0].y - pts[7].y;
		var aLen = Math.hypot(adx, ady) || 1;
		var ux = adx / aLen;
		var uy = ady / aLen;
		var nx = -uy;
		var ny = ux;
		var arrow = {
			nockX: pts[7].x - ux * 14,
			nockY: pts[7].y - uy * 14,
			tipX: pts[0].x + ux * 16,
			tipY: pts[0].y + uy * 16,
		};

		/* 화살 광채 + 샤프트 */
		line(arrow.nockX, arrow.nockY, arrow.tipX, arrow.tipY);
		stroke(0xe7bc6c, 0.22, 6.0);
		stroke(0xfff5d6, 0.88, 1.8);

		/* 미세 화살 깃 */
		var fx = arrow.nockX + ux * 8;
		var fy = arrow.nockY + uy * 8;
		g.beginPath();
		g.moveTo(fx, fy);
		g.lineTo(arrow.nockX - ux * 4 + nx * 6, arrow.nockY - uy * 4 + ny * 6);
		g.moveTo(fx, fy);
		g.lineTo(arrow.nockX - ux * 4 - nx * 6, arrow.nockY - uy * 4 - ny * 6);
		stroke(0xd4a657, 0.65, 1.2);

		/* 날카로운 화살촉 */
		g.beginPath();
		g.moveTo(arrow.tipX, arrow.tipY);
		g.lineTo(arrow.tipX - ux * 12 + nx * 5.5, arrow.tipY - uy * 12 + ny * 5.5);
		g.moveTo(arrow.tipX, arrow.tipY);
		g.lineTo(arrow.tipX - ux * 12 - nx * 5.5, arrow.tipY - uy * 12 - ny * 5.5);
		stroke(0xfff9e6, 0.92, 1.6);

		return arrow;
	}

	/* ══════════════════════════════════════════
	   5. PixiJS 초기화 & 렌더 루프
	   ══════════════════════════════════════════ */

	async function pixiInit() {
		genBg();
		skyStageEl = document.querySelector(".sky-stage");
		headerEl = document.querySelector("body > header");

		var res = Math.min(window.devicePixelRatio || 1, 2);
		app = new PIXI.Application();
		await app.init({
			backgroundAlpha: 0,
			width: W,
			height: H,
			antialias: false,
			resolution: res,
			autoStart: false,
			sharedTicker: false,
			preference: "webgl",
			powerPreference: "low-power",
		});

		var cv = app.canvas;
		cv.id = "constellation-canvas";
		cv.setAttribute("aria-hidden", "true");
		/* 모바일은 주소창이 접혀도 변하지 않는 100vh로 고정해 스크롤 중 버퍼 재할당 방지 */
		Object.assign(cv.style, {
			position: "fixed",
			top: "0",
			left: "0",
			width: "100%",
			height: isMobile ? "100vh" : "100%",
			pointerEvents: "none",
			zIndex: "0",
			opacity: "1",
		});
		document.body.prepend(cv);

		var nebulaLayer = new PIXI.Container();
		var bgLayer = new PIXI.Container();
		var conLayer = new PIXI.Container();
		var fxLayer = new PIXI.Container();
		app.stage.addChild(nebulaLayer, bgLayer, conLayer, fxLayer);

		var addSprite = function (layer, texture, scale) {
			var sp = new PIXI.Sprite(texture);
			sp.anchor.set(0.5);
			if (scale) sp.scale.set(scale);
			layer.addChild(sp);
			return sp;
		};

		/* 부드러운 앤틱 황금·호박빛 천문 성운 스프라이트 5개 */
		var nebulaTex = makeNebulaTex(128);
		var nebulaDefs = [
			{ x: 0.72, y: 0.16, scale: 3.4, alpha: 0.20, tint: 0xd4a657, speed: 0.0005 },
			{ x: 0.64, y: 0.22, scale: 2.4, alpha: 0.12, tint: 0xf1d79c, speed: 0.0007 },
			{ x: 0.26, y: 0.18, scale: 3.6, alpha: 0.14, tint: 0x9c6b32, speed: 0.0004 },
			{ x: 0.46, y: 0.34, scale: 4.2, alpha: 0.09, tint: 0x6b4620, speed: 0.0003 },
			{ x: 0.80, y: 0.76, scale: 3.8, alpha: 0.07, tint: 0x7c5328, speed: 0.0004 },
		];
		var nebulaSprites = nebulaDefs.map(function (nd) {
			var ns = addSprite(nebulaLayer, nebulaTex);
			ns.blendMode = "add";
			ns.tint = nd.tint;
			return ns;
		});

		/* 실제 화소의 2배로 그린 뒤 축소해 별 가장자리를 매끄럽게 유지 */
		var texScale = res * 2;
		var bgSprites = makeBgStarTextures(texScale).map(function (tex) {
			return addSprite(bgLayer, tex, 1 / texScale);
		});

		/* 별자리 선화 스프라이트. 텍스처는 layout()에서 화면 크기에 맞춰 생성 */
		var conSprite = new PIXI.Sprite();
		conLayer.addChild(conSprite);

		/* 화살축 따라 흐르는 별빛 펄스 (2개) */
		var pulseTex = makeDiscTex([{ r: 2.2, color: 0xfff9e6, alpha: 0.95 }, { r: 7, color: 0xe7bc6c, alpha: 0.25 }], texScale);
		var arrowPulses = [
			{ progress: 0.05, speed: 0.0065, sprite: addSprite(conLayer, pulseTex, 1 / texScale) },
			{ progress: 0.55, speed: 0.0065, sprite: addSprite(conLayer, pulseTex, 1 / texScale) },
		];

		/* 궁수자리 별 4각 회절 플레어 스프라이트 */
		var flareTex = makeStarFlareTex(96);
		var starSprites = STARS.map(function (st) {
			var fs = addSprite(conLayer, flareTex);
			fs.blendMode = "add";
			fs.tint = st.c;
			return fs;
		});

		/* 유성 최대 4개분 스프라이트 재사용 */
		var lineTex = makeLineTex();
		var headTex = makeDiscTex([{ r: 3, color: 0xfffaf0, alpha: 1 }], texScale);
		var meteorSprites = [0, 1, 2, 3].map(function () {
			var set = {
				core: addSprite(fxLayer, lineTex),
				glow: addSprite(fxLayer, lineTex),
				head: addSprite(fxLayer, headTex),
			};
			set.core.tint = 0xfae3af;
			set.glow.tint = 0xe7bc6c;
			set.core.visible = set.glow.visible = set.head.visible = false;
			return set;
		});

		var box = null;
		var arrow = null;
		var conX = 0, conY = 0;

		/* 화면 크기 측정 -> 캔버스 크기 조정 -> 별자리 선화 재생성 */
		function layout() {
			W = document.documentElement.clientWidth || window.innerWidth;
			H = cv.clientHeight || window.innerHeight;
			if (app.screen.width !== W || app.screen.height !== H) app.renderer.resize(W, H);

			var next = measureSkyBox(W, H);
			if (box && next.left === box.left && next.top === box.top && next.width === box.width && next.height === box.height) return;
			box = next;

			/* 선화 여백: 천구 호가 위아래로 넘치는 만큼 확보. 시작점을 화소 격자에 맞춰 선명도 유지 */
			var pad = Math.ceil(box.height * 0.2) + 24;
			conX = Math.floor((box.left - pad) * res) / res;
			conY = Math.floor((box.top - pad) * res) / res;
			var c = makeCanvas((box.width + pad * 2 + 1) * res, (box.height + pad * 2 + 1) * res);
			var g = c.getContext("2d");
			g.setTransform(res, 0, 0, res, (box.left - conX) * res, (box.top - conY) * res);
			arrow = drawConstellation(g, box);

			var old = conSprite.texture;
			conSprite.texture = PIXI.Texture.from(c);
			conSprite.scale.set(1 / res);
			if (old && old !== PIXI.Texture.EMPTY) old.destroy(true);
		}

		window.addEventListener("mousemove", function (e) {
			tmx = e.clientX / W;
			tmy = e.clientY / H;
		}, { passive: true });
		window.addEventListener("scroll", function () {
			scrollY = window.scrollY;
		}, { passive: true });

		/* 빈 밤하늘 클릭 시 황금 화살 유성 발사 */
		document.addEventListener("click", function (e) {
			if (!app || !(e.target instanceof Element)) return;
			if (e.target.closest("a, button, header, .hub-card, .lightbox, .lang-dropdown")) return;
			spawnSS(W, H, e.clientX - 40, e.clientY + 14, true);
		});

		scrollY = window.scrollY;
		layout();

		var layoutDirty = false;
		var markDirty = function () { layoutDirty = true; };
		window.addEventListener("resize", markDirty, { passive: true });
		if (window.ResizeObserver) {
			var ro = new ResizeObserver(markDirty);
			if (headerEl) ro.observe(headerEl);
			if (skyStageEl) ro.observe(skyStageEl);
		}

		function draw(t, dt) {
			mx += (tmx - mx) * (1 - Math.pow(0.94, dt));
			my += (tmy - my) * (1 - Math.pow(0.94, dt));
			var dx = mx - 0.5;
			var dy = my - 0.5;

			/* 스크롤에 따른 우아한 페이드 (상단 스카이에서 선명 -> 카드 영역에서 은은함) */
			var scrollFade = Math.max(0.15, 1 - Math.min(1, scrollY / 340) * 0.85);
			conLayer.alpha = scrollFade;

			/* 성운 호흡 */
			var baseSize = Math.min(W, H) * 0.24;
			for (var n = 0; n < nebulaDefs.length; n++) {
				var nd = nebulaDefs[n];
				var nsp = nebulaSprites[n];
				var breath = 0.88 + 0.12 * Math.sin(t * nd.speed + n * 1.4);
				nsp.x = nd.x * W + dx * 16;
				nsp.y = nd.y * H + dy * 10 - scrollY * 0.05;
				nsp.width = nsp.height = baseSize * nd.scale * breath;
				nsp.alpha = nd.alpha * (n < 2 ? (0.45 + 0.55 * scrollFade) : 1);
			}

			/* 핀포인트 심우주 배경 별 */
			for (var bi = 0; bi < bgStars.length; bi++) {
				var bs = bgStars[bi];
				var bsp = bgSprites[bi];
				var by = bs.y * H + dy * bs.depth * 36 - scrollY * bs.depth * 0.08;
				if (by < -10) by += H + 20;
				bsp.x = bs.x * W + dx * bs.depth * 60;
				bsp.y = by;
				bsp.alpha = Math.min(0.95, Math.max(0.05, bs.b * (0.64 + 0.36 * Math.sin(t * bs.ts + bs.to))));
			}

			/* 궁수자리 별자리: 선화는 통째로 이동 */
			var offX = dx * 18;
			var offY = dy * 10 - scrollY * 0.18;
			var left = box.left + offX;
			var top = box.top + offY;
			conSprite.x = conX + offX;
			conSprite.y = conY + offY;

			/* 화살축을 따라 흐르는 황금 별빛 펄스 */
			for (var ap = 0; ap < arrowPulses.length; ap++) {
				var pulse = arrowPulses[ap];
				pulse.progress += pulse.speed * dt;
				if (pulse.progress > 1) pulse.progress -= 1;
				pulse.sprite.x = left + arrow.nockX + (arrow.tipX - arrow.nockX) * pulse.progress;
				pulse.sprite.y = top + arrow.nockY + (arrow.tipY - arrow.nockY) * pulse.progress;
				pulse.sprite.alpha = Math.sin(pulse.progress * Math.PI);
			}

			/* 4각 광학 회절 별 스프라이트 위치/반짝임 업데이트 */
			for (var k = 0; k < STARS.length; k++) {
				var st = STARS[k];
				var sp = starSprites[k];
				sp.x = left + st.x * box.width;
				sp.y = top + st.y * box.height;
				var prox = Math.max(0, 1 - Math.hypot(sp.x - mx * W, sp.y - my * H) / 240);
				var twinkle = 0.84 + 0.16 * Math.sin(t * 0.0022 + k * 1.1);
				sp.width = sp.height = (W < 560 ? 28 : 38) * st.s * (1 + prox * 0.35);
				sp.alpha = Math.min(1, st.b * twinkle + prox * 0.22);
			}

			/* ─── FX: 황금 화살 유성 ─── */
			ssTimer += dt;
			if (ssTimer >= ssInterval) {
				ssTimer = 0;
				ssInterval = 160 + Math.random() * 240;
				spawnSS(W, H);
			}

			for (var shi = shootingStars.length - 1; shi >= 0; shi--) {
				var ss = shootingStars[shi];
				ss.x += ss.vx * dt * 0.72;
				ss.y += ss.vy * dt * 0.72;
				ss.life -= ss.decay * dt * 0.55;
				if (ss.life <= 0 || ss.x > W + 90 || ss.y < -90 || ss.y > H + 90) shootingStars.splice(shi, 1);
			}
			for (var mi = 0; mi < meteorSprites.length; mi++) {
				var ms = meteorSprites[mi];
				var sh = shootingStars[mi];
				ms.core.visible = ms.glow.visible = ms.head.visible = Boolean(sh);
				if (!sh) continue;
				/* 선은 꼬리와 머리의 중점에 놓고 회전. 텍스처 절반이 투명이라 높이는 선 두께의 2배 */
				var half = 9 * sh.life;
				ms.core.x = ms.glow.x = sh.x - sh.vx * half;
				ms.core.y = ms.glow.y = sh.y - sh.vy * half;
				ms.core.rotation = ms.glow.rotation = Math.atan2(sh.vy, sh.vx);
				ms.core.width = ms.glow.width = Math.hypot(sh.vx, sh.vy) * half * 2;
				ms.core.height = sh.width * sh.life * 2;
				ms.glow.height = sh.width * 3.8 * sh.life * 2;
				ms.core.alpha = sh.life * 0.72;
				ms.glow.alpha = sh.life * 0.16;
				ms.head.x = sh.x;
				ms.head.y = sh.y;
				ms.head.scale.set((1.8 + sh.life * 1.2) / 3 / texScale);
				ms.head.alpha = sh.life * 0.95;
			}

			app.render();
		}

		/* ─── 프레임 조절 ───
		   고주사율 화면은 60fps 안팎, 모바일은 30fps로 제한.
		   그래도 기기가 못 따라오면 30fps -> 해상도 1배 -> 12fps 순으로 자동 하향 */
		var minGap = isMobile ? 28 : 12.5;
		var speed = isMobile ? 0.5 : 1;
		var LEVEL_LIMITS = [24, 40, 60]; /* 단계별 허용 평균 프레임 간격(ms) */
		var level = 0;
		var lastRaf = 0;
		var lastDraw = 0;
		var sampleSum = 0;
		var sampleCount = 0;
		var slowWindows = 0;
		var measureFrom = performance.now() + 1500;
		var rafId = 0;

		function lowerQuality() {
			level++;
			if (level === 1) {
				minGap = 28;
				document.documentElement.classList.add("sky-lite");
			} else if (level === 2) {
				app.renderer.resize(W, H, 1);
			} else {
				minGap = 80;
			}
		}

		/* 1초 단위 평균 프레임 간격 확인. 순간 끊김에 반응하지 않도록 2회 연속 느릴 때만 하향 */
		function monitor(now) {
			var gap = now - lastRaf;
			if (level >= LEVEL_LIMITS.length || now < measureFrom || gap > 1000) return;
			sampleSum += gap;
			sampleCount++;
			if (sampleSum < 1000) return;
			var avg = sampleSum / sampleCount;
			sampleSum = sampleCount = 0;
			slowWindows = avg > LEVEL_LIMITS[level] ? slowWindows + 1 : 0;
			if (slowWindows >= 2) {
				slowWindows = 0;
				lowerQuality();
			}
		}

		function frame(now) {
			rafId = requestAnimationFrame(frame);
			monitor(now);
			lastRaf = now;
			var gap = now - lastDraw;
			if (gap < minGap) return;
			lastDraw = now;
			if (layoutDirty) {
				layoutDirty = false;
				layout();
			}
			draw(performance.now(), Math.min(gap, 100) / (1000 / 60) * speed);
		}

		function resume() {
			if (rafId) return;
			lastRaf = lastDraw = performance.now();
			rafId = requestAnimationFrame(frame);
		}

		function pause() {
			cancelAnimationFrame(rafId);
			rafId = 0;
		}

		/* 모바일 앱 런처가 화면을 덮는 동안 정지 -> 안에서 실행 중인 게임에 자원 양보 */
		new MutationObserver(function () {
			if (document.body.classList.contains("app-launcher-open")) pause();
			else resume();
		}).observe(document.body, { attributes: true, attributeFilter: ["class"] });

		resume();
	}

	/* ══════════════════════════════════════════
	   6. 부트
	   ══════════════════════════════════════════ */

	function start() {
		if (typeof PIXI === "undefined") {
			return;
		}
		pixiInit().catch(function () { /* WebGL 불가 시 조용히 종료 */ });
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", start);
	} else {
		start();
	}
})();
