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

	function getSkyBox(w, h) {
		var topOffset = headerEl ? headerEl.offsetHeight : 68;
		var stageH = skyStageEl ? skyStageEl.offsetHeight : Math.max(130, Math.min(216, h * 0.21));
		var spanW = w >= 900 ? Math.min(w * 0.52, 660) : (w >= 560 ? Math.min(w * 0.72, 500) : w * 0.86);
		var left = (w - spanW) * 0.5;
		var padY = stageH * 0.09;
		var top = topOffset + padY - scrollY * 0.18;
		var height = Math.max(82, stageH - padY * 2);
		return { left: left, top: top, width: spanW, height: height };
	}

	function mapStar(star, box) {
		var pxOffset = (mx - 0.5) * 18;
		var pyOffset = (my - 0.5) * 10;
		return {
			x: box.left + star.x * box.width + pxOffset,
			y: box.top + star.y * box.height + pyOffset,
		};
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
	   4. PixiJS 초기화
	   ══════════════════════════════════════════ */

	async function pixiInit() {
		genBg();
		skyStageEl = document.querySelector(".sky-stage");
		headerEl = document.querySelector("body > header");

		app = new PIXI.Application();
		await app.init({
			backgroundAlpha: 0,
			resizeTo: window,
			antialias: true,
			resolution: Math.min(window.devicePixelRatio || 1, 2),
			autoDensity: true,
			preference: "webgl",
			powerPreference: "low-power",
		});

		var cv = app.canvas;
		cv.id = "constellation-canvas";
		cv.setAttribute("aria-hidden", "true");
		Object.assign(cv.style, {
			position: "fixed",
			top: "0",
			left: "0",
			width: "100%",
			height: "100%",
			pointerEvents: "none",
			zIndex: "0",
			opacity: "1",
		});
		document.body.prepend(cv);

		var nebulaLayer = new PIXI.Container();
		var bgLayer = new PIXI.Container();
		var conLayer = new PIXI.Container();
		var fxLayer = new PIXI.Container();

		app.stage.addChild(nebulaLayer);
		app.stage.addChild(bgLayer);
		app.stage.addChild(conLayer);
		app.stage.addChild(fxLayer);

		var bgGfx = new PIXI.Graphics();
		bgLayer.addChild(bgGfx);
		var conGfx = new PIXI.Graphics();
		conLayer.addChild(conGfx);
		var fxGfx = new PIXI.Graphics();
		fxLayer.addChild(fxGfx);

		var nebulaTex = makeNebulaTex(128);
		var flareTex = makeStarFlareTex(96);

		/* 부드러운 앤틱 황금·호박빛 천문 성운 스프라이트 5개 */
		var nebulaDefs = [
			{ x: 0.72, y: 0.16, scale: 3.4, alpha: 0.20, tint: 0xd4a657, speed: 0.0005 },
			{ x: 0.64, y: 0.22, scale: 2.4, alpha: 0.12, tint: 0xf1d79c, speed: 0.0007 },
			{ x: 0.26, y: 0.18, scale: 3.6, alpha: 0.14, tint: 0x9c6b32, speed: 0.0004 },
			{ x: 0.46, y: 0.34, scale: 4.2, alpha: 0.09, tint: 0x6b4620, speed: 0.0003 },
			{ x: 0.80, y: 0.76, scale: 3.8, alpha: 0.07, tint: 0x7c5328, speed: 0.0004 },
		];
		var nebulaSprites = [];
		for (var ni = 0; ni < nebulaDefs.length; ni++) {
			var ns = new PIXI.Sprite(nebulaTex);
			ns.anchor.set(0.5);
			ns.blendMode = "add";
			ns.tint = nebulaDefs[ni].tint;
			nebulaLayer.addChild(ns);
			nebulaSprites.push(ns);
		}

		/* 궁수자리 별 4각 회절 플레어 스프라이트 */
		var starSprites = [];
		for (var si = 0; si < STARS.length; si++) {
			var fs = new PIXI.Sprite(flareTex);
			fs.anchor.set(0.5);
			fs.blendMode = "add";
			fs.tint = STARS[si].c;
			conLayer.addChild(fs);
			starSprites.push(fs);
		}

		/* 화살축 따라 흐르는 별빛 펄스 (2개) */
		var arrowPulses = [
			{ progress: 0.05, speed: 0.0065 },
			{ progress: 0.55, speed: 0.0065 },
		];

		window.addEventListener("mousemove", function (e) {
			tmx = e.clientX / W;
			tmy = e.clientY / H;
		}, { passive: true });
		window.addEventListener("scroll", function () {
			scrollY = window.scrollY;
		}, { passive: true });
		window.addEventListener("resize", function () {
			W = window.innerWidth;
			H = window.innerHeight;
		}, { passive: true });

		/* 빈 밤하늘 클릭 시 황금 화살 유성 발사 */
		document.addEventListener("click", function (e) {
			if (!app || !(e.target instanceof Element)) return;
			if (e.target.closest("a, button, header, .hub-card, .lightbox, .lang-dropdown")) return;
			spawnSS(app.screen.width, app.screen.height, e.clientX - 40, e.clientY + 14, true);
		});

		scrollY = window.scrollY;

		var frameSkip = isMobile ? 1 : 0;
		var frameCount = 0;

		/* ══════════════════════════════════════
		   5. 메인 렌더 루프
		   ══════════════════════════════════════ */

		app.ticker.add(function (ticker) {
			if (frameSkip > 0) {
				frameCount++;
				if (frameCount % 2 !== 0) return;
			}

			var t = performance.now();
			var w = app.screen.width;
			var h = app.screen.height;
			W = w;
			H = h;
			var dt = ticker.deltaTime;

			mx += (tmx - mx) * 0.06;
			my += (tmy - my) * 0.06;
			var mPx = mx * w;
			var mPy = my * h;

			/* 스크롤에 따른 우아한 페이드 (상단 스카이에서 선명 -> 카드 영역에서 은은함) */
			var scrollFade = Math.max(0.15, 1 - Math.min(1, scrollY / 340) * 0.85);
			conLayer.alpha = scrollFade;

			/* 성운 호흡 */
			var baseSize = Math.min(w, h) * 0.24;
			for (var n = 0; n < nebulaDefs.length; n++) {
				var nd = nebulaDefs[n];
				var nsp = nebulaSprites[n];
				var breath = 0.88 + 0.12 * Math.sin(t * nd.speed + n * 1.4);
				nsp.x = nd.x * w + (mx - 0.5) * 16;
				nsp.y = nd.y * h + (my - 0.5) * 10 - scrollY * 0.05;
				nsp.width = baseSize * nd.scale * breath;
				nsp.height = baseSize * nd.scale * breath;
				nsp.alpha = nd.alpha * (n < 2 ? (0.45 + 0.55 * scrollFade) : 1);
			}

			/* 핀포인트 심우주 배경 별 */
			bgGfx.clear();
			for (var bi = 0; bi < bgStars.length; bi++) {
				var bs = bgStars[bi];
				var tw = Math.sin(t * bs.ts + bs.to);
				var bx = bs.x * w + (mx - 0.5) * bs.depth * 60;
				var by = bs.y * h + (my - 0.5) * bs.depth * 36 - scrollY * bs.depth * 0.08;
				if (by < -10) by += h + 20;
				var bA = Math.min(0.95, Math.max(0.05, bs.b * (0.64 + 0.36 * tw)));
				bgGfx.circle(bx, by, bs.s);
				bgGfx.fill({ color: bs.color, alpha: bA });
				if (bs.flare) {
					var fl = bs.s * 3.0;
					bgGfx.moveTo(bx - fl, by);
					bgGfx.lineTo(bx + fl, by);
					bgGfx.moveTo(bx, by - fl);
					bgGfx.lineTo(bx, by + fl);
					bgGfx.stroke({ color: bs.color, alpha: bA * 0.42, width: 0.65 });
				}
			}

			/* 궁수자리 별자리: 활 + 시위 + 화살 + 주전자 */
			conGfx.clear();
			var box = getSkyBox(w, h);
			var pts = [];
			for (var pi = 0; pi < STARS.length; pi++) {
				pts.push(mapStar(STARS[pi], box));
			}

			/* 0) 앤틱 아스트롤라베 천구 호 (은은한 세피아 브라스 세선) */
			conGfx.circle(box.left + box.width * 0.52, box.top + box.height * 0.52, Math.min(box.width * 0.44, box.height * 0.68));
			conGfx.stroke({ color: 0xd4a657, alpha: 0.14, width: 0.85 });

			/* 1) 주전자 보조 별자리선 (은은한 앤틱 양피지 골드) */
			for (var tl = 0; tl < TEAPOT_LINES.length; tl++) {
				var pair = TEAPOT_LINES[tl];
				var tA = pts[pair[0]];
				var tB = pts[pair[1]];
				conGfx.moveTo(tA.x, tA.y);
				conGfx.lineTo(tB.x, tB.y);
				conGfx.stroke({ color: 0xdfd0b4, alpha: 0.24, width: 0.9 });
			}

			/* 2) 팽팽하게 당겨진 시위 (Kaus Borealis -> Tau Sgr -> Kaus Australis) */
			conGfx.moveTo(pts[2].x, pts[2].y);
			conGfx.lineTo(pts[7].x, pts[7].y);
			conGfx.lineTo(pts[3].x, pts[3].y);
			conGfx.stroke({ color: 0xf7e3b5, alpha: 0.36, width: 1.05 });

			/* 3) 유려한 황금빛 궁수자리 활 호 (2차 베지에가 Kaus Media를 정확히 통과하도록 제어점 역산) */
			var pStart = pts[2];
			var pMid = pts[1];
			var pEnd = pts[3];
			var ctrlX = 2 * pMid.x - 0.5 * (pStart.x + pEnd.x);
			var ctrlY = 2 * pMid.y - 0.5 * (pStart.y + pEnd.y);

			var drawBowArc = function (strokeColor, strokeAlpha, strokeWidth) {
				var steps = 28;
				conGfx.moveTo(pStart.x, pStart.y);
				for (var sIdx = 1; sIdx <= steps; sIdx++) {
					var u = sIdx / steps;
					var inv = 1 - u;
					var bxPos = inv * inv * pStart.x + 2 * inv * u * ctrlX + u * u * pEnd.x;
					var byPos = inv * inv * pStart.y + 2 * inv * u * ctrlY + u * u * pEnd.y;
					conGfx.lineTo(bxPos, byPos);
				}
				conGfx.stroke({ color: strokeColor, alpha: strokeAlpha, width: strokeWidth });
			};
			drawBowArc(0xe7bc6c, 0.2, 5.5);
			drawBowArc(0xfae3af, 0.78, 1.85);

			/* 4) 하늘을 겨눈 빛나는 화살 (Tau Sgr -> Alnasl + 연장 화살촉) */
			var tailPt = pts[7];
			var headPt = pts[0];
			var adx = headPt.x - tailPt.x;
			var ady = headPt.y - tailPt.y;
			var aLen = Math.hypot(adx, ady) || 1;
			var ux = adx / aLen;
			var uy = ady / aLen;
			var nx = -uy;
			var ny = ux;

			var nockX = tailPt.x - ux * 14;
			var nockY = tailPt.y - uy * 14;
			var tipX = headPt.x + ux * 16;
			var tipY = headPt.y + uy * 16;

			/* 화살 광채 + 샤프트 */
			conGfx.moveTo(nockX, nockY);
			conGfx.lineTo(tipX, tipY);
			conGfx.stroke({ color: 0xe7bc6c, alpha: 0.22, width: 6.0 });
			conGfx.moveTo(nockX, nockY);
			conGfx.lineTo(tipX, tipY);
			conGfx.stroke({ color: 0xfff5d6, alpha: 0.88, width: 1.8 });

			/* 미세 화살 깃 */
			conGfx.moveTo(nockX + ux * 8, nockY + uy * 8);
			conGfx.lineTo(nockX - ux * 4 + nx * 6, nockY - uy * 4 + ny * 6);
			conGfx.moveTo(nockX + ux * 8, nockY + uy * 8);
			conGfx.lineTo(nockX - ux * 4 - nx * 6, nockY - uy * 4 - ny * 6);
			conGfx.stroke({ color: 0xd4a657, alpha: 0.65, width: 1.2 });

			/* 날카로운 화살촉 */
			conGfx.moveTo(tipX, tipY);
			conGfx.lineTo(tipX - ux * 12 + nx * 5.5, tipY - uy * 12 + ny * 5.5);
			conGfx.moveTo(tipX, tipY);
			conGfx.lineTo(tipX - ux * 12 - nx * 5.5, tipY - uy * 12 - ny * 5.5);
			conGfx.stroke({ color: 0xfff9e6, alpha: 0.92, width: 1.6 });

			/* 5) 화살축을 따라 흐르는 황금 별빛 펄스 */
			for (var ap = 0; ap < arrowPulses.length; ap++) {
				var pulseObj = arrowPulses[ap];
				pulseObj.progress += pulseObj.speed * dt;
				if (pulseObj.progress > 1) pulseObj.progress -= 1;
				var pX = nockX + (tipX - nockX) * pulseObj.progress;
				var pY = nockY + (tipY - nockY) * pulseObj.progress;
				var pAlpha = Math.sin(pulseObj.progress * Math.PI);
				conGfx.circle(pX, pY, 2.2);
				conGfx.fill({ color: 0xfff9e6, alpha: pAlpha * 0.95 });
				conGfx.circle(pX, pY, 7);
				conGfx.fill({ color: 0xe7bc6c, alpha: pAlpha * 0.25 });
			}

			/* 6) 4각 광학 회절 별 스프라이트 위치/반짝임 업데이트 */
			for (var k = 0; k < STARS.length; k++) {
				var st = STARS[k];
				var pt = pts[k];
				var spSprite = starSprites[k];
				var distX = pt.x - mPx;
				var distY = pt.y - mPy;
				var prox = Math.max(0, 1 - Math.hypot(distX, distY) / 240);
				var twinkle = 0.84 + 0.16 * Math.sin(t * 0.0022 + k * 1.1);
				var flareSz = (w < 560 ? 28 : 38) * st.s * (1 + prox * 0.35);

				spSprite.x = pt.x;
				spSprite.y = pt.y;
				spSprite.width = flareSz;
				spSprite.height = flareSz;
				spSprite.alpha = Math.min(1, st.b * twinkle + prox * 0.22);
			}

			/* ─── FX: 황금 화살 유성 ─── */
			ssTimer += dt;
			if (ssTimer >= ssInterval) {
				ssTimer = 0;
				ssInterval = 160 + Math.random() * 240;
				spawnSS(w, h);
			}

			fxGfx.clear();
			for (var shi = shootingStars.length - 1; shi >= 0; shi--) {
				var ss = shootingStars[shi];
				ss.x += ss.vx * dt * 0.72;
				ss.y += ss.vy * dt * 0.72;
				ss.life -= ss.decay * dt * 0.55;

				if (ss.life <= 0 || ss.x > w + 90 || ss.y < -90 || ss.y > h + 90) {
					shootingStars.splice(shi, 1);
					continue;
				}

				var tailX = ss.x - ss.vx * 18 * ss.life;
				var tailY = ss.y - ss.vy * 18 * ss.life;

				fxGfx.moveTo(ss.x, ss.y);
				fxGfx.lineTo(tailX, tailY);
				fxGfx.stroke({ color: 0xfae3af, alpha: ss.life * 0.72, width: ss.width * ss.life });

				fxGfx.moveTo(ss.x, ss.y);
				fxGfx.lineTo(tailX, tailY);
				fxGfx.stroke({ color: 0xe7bc6c, alpha: ss.life * 0.16, width: ss.width * 3.8 * ss.life });

				fxGfx.circle(ss.x, ss.y, 1.8 + ss.life * 1.2);
				fxGfx.fill({ color: 0xfffaf0, alpha: ss.life * 0.95 });
			}
		});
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
