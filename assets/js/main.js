// 모바일 앱 런처(iframe) 안에서 포털 메인이 다시 로드된 경우(게임의 ArcherLab 링크 등),
// 런처 오버레이를 닫아 달라고 부모 포털에 알립니다. 같은 오리진 부모에게만 전달됩니다.
(() => {
	try {
		if (window.parent && window.parent !== window) {
			window.parent.postMessage({ type: "archerlab:go-home", nested: true }, window.location.origin);
		}
	} catch (error) {
		/* cross-origin parent: nothing to notify */
	}
})();

// DOMContentLoaded 이벤트는 HTML 문서가 완전히 파싱되었을 때 발생합니다.
document.addEventListener("DOMContentLoaded", () => { var __oc0;
	const LANGUAGE_STORAGE_KEY = "archerlab:language";

	const normalizeLanguage = (value) => {
		if (!value || typeof value !== "string") {
			return null;
		}
		const lowered = value.toLowerCase();
		if (lowered.startsWith("ko")) {
			return "ko";
		}
		if (lowered.startsWith("en")) {
			return "en";
		}
		return null;
	};

	const detectBrowserLanguage = () => {
		const candidate = Array.isArray(navigator.languages) && navigator.languages.length
			? navigator.languages[0]
			: navigator.language || navigator.userLanguage || "";
		return normalizeLanguage(candidate);
	};

	const getStoredLanguage = () => {
		try {
			return localStorage.getItem(LANGUAGE_STORAGE_KEY);
		} catch (error) {
			return null;
		}
	};

	const setStoredLanguage = (code) => {
		if (!code) {
			return;
		}
		try {
			localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
		} catch (error) {
			// 저장이 불가능한 환경에서는 조용히 무시합니다.
		}
	};

	const currentLanguage = normalizeLanguage((((__oc0 = document.documentElement) === null || __oc0 === void 0 ? void 0 : __oc0.lang)) || "");
	const storedLanguage = normalizeLanguage(getStoredLanguage());
	const browserLanguage = detectBrowserLanguage();

	/* ── 커스텀 언어 드롭다운 ── */
	const dropdowns = document.querySelectorAll("[data-lang-dropdown]");

	// 자동 언어 리다이렉트 (첫 방문 시). 봇은 색인된 언어 페이지에 남긴다.
	// 판별에 걸리더라도 연도, 필터, 런처 초기화는 계속한다.
	const isBot = /bot|crawl|spider|slurp|facebookexternalhit|mediapartners/i.test(navigator.userAgent);
	if (!isBot) {
		const preferredLanguage = storedLanguage || browserLanguage;
		if (preferredLanguage && currentLanguage && preferredLanguage !== currentLanguage) {
			const firstDropdown = dropdowns[0];
			if (firstDropdown) {
				const matchItem = firstDropdown.querySelector(`[data-lang-code="${preferredLanguage}"]`);
				if (((matchItem === null || matchItem === void 0 ? void 0 : matchItem.dataset.langUrl))) {
					setStoredLanguage(preferredLanguage);
					window.location.replace(matchItem.dataset.langUrl);
					return;
				}
			}
		}
	}

	if (!storedLanguage && currentLanguage) {
		setStoredLanguage(currentLanguage);
	}

	dropdowns.forEach((dropdown) => {
		const toggle = dropdown.querySelector(".lang-dropdown__toggle");
		const menu = dropdown.querySelector(".lang-dropdown__menu");
		const items = dropdown.querySelectorAll(".lang-dropdown__item");

		if (!toggle || !menu) return;

		const open = () => {
			dropdown.setAttribute("data-open", "");
			toggle.setAttribute("aria-expanded", "true");
		};

		const close = () => {
			dropdown.removeAttribute("data-open");
			toggle.setAttribute("aria-expanded", "false");
		};

		const isOpen = () => dropdown.hasAttribute("data-open");

		toggle.addEventListener("click", (e) => {
			e.stopPropagation();
			isOpen() ? close() : open();
		});

		// ESC 키로 닫기
		dropdown.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && isOpen()) {
				close();
				toggle.focus();
			}
		});

		// 외부 클릭 시 닫기
		document.addEventListener("click", (e) => {
			if (isOpen() && !dropdown.contains(e.target)) {
				close();
			}
		});

		// 항목 선택
		items.forEach((item) => {
			item.addEventListener("click", () => {
				const langCode = item.dataset.langCode;
				const langUrl = item.dataset.langUrl;
				if (langCode) {
					setStoredLanguage(langCode);
				}
				if (langUrl) {
					window.location.href = langUrl;
				}
			});

			// 키보드 접근성
			item.setAttribute("tabindex", "0");
			item.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					item.click();
				}
			});
		});
	});

	const languageLinkTargets = {
		itstory: {
			ko: "https://itstory.archerlab.dev",
			en: "https://itstory.archerlab.dev/index-en"
		},
		walkwithme: {
			ko: "https://chatbot.archerlab.dev",
			en: "https://chatbot.archerlab.dev/index-en"
		}
	};

	const resolveActiveLanguage = () => currentLanguage || normalizeLanguage(getStoredLanguage()) || browserLanguage || "ko";

	const syncExternalLanguageLinks = () => {
		const languageCode = resolveActiveLanguage();
		const linkNodes = document.querySelectorAll("[data-language-link][data-link-key]");
		if (!linkNodes.length) {
			return;
		}
		linkNodes.forEach((node) => { var __oc1;
			const linkKey = (((__oc1 = node.dataset) === null || __oc1 === void 0 ? void 0 : __oc1.linkKey));
			if (!linkKey) {
				return;
			}
			const targets = languageLinkTargets[linkKey];
			if (!targets) {
				return;
			}
			node.href = targets[languageCode] || targets.en || node.href;
		});
	};

	syncExternalLanguageLinks();

	const enableImageClickBursts = () => { var __oc2, __oc3;
		const reduceMotion = (((__oc3 = (__oc2 = window.matchMedia) === null || __oc2 === void 0 ? void 0 : __oc2.call(window, "(prefers-reduced-motion: reduce)")) === null || __oc3 === void 0 ? void 0 : __oc3.matches));
		if (reduceMotion) {
			return;
		}

		const interactiveSelector = [
			"a",
			"button",
			"[role='button']",
			".hub-card",
			".lang-dropdown__item"
		].join(",");

		document.addEventListener("pointerdown", (event) => {
			if (event.button !== 0 || !(event.target instanceof Element)) {
				return;
			}

			const target = event.target.closest(interactiveSelector);
			if (!target || target.closest(".lightbox")) {
				return;
			}

			const burst = document.createElement("span");
			burst.className = "ui-click-burst";
			burst.style.left = `${event.clientX}px`;
			burst.style.top = `${event.clientY}px`;
			document.body.appendChild(burst);
			burst.addEventListener("animationend", () => burst.remove(), { once: true });
		}, { passive: true });
	};

	enableImageClickBursts();

	// 푸터 연도를 채울 span 요소를 id로 선택합니다.
	const yearEl = document.getElementById("year");
	// 요소가 존재하는 경우에만 값을 업데이트해 오류를 방지합니다.
	if (yearEl) {
		// 현재 연도를 구한 뒤 텍스트 콘텐츠로 삽입합니다.
		yearEl.textContent = new Date().getFullYear();
	}

	/* ── 카테고리 탭 필터 ── */
	const tabBtns = document.querySelectorAll('.tab-btn');
	const hubCards = document.querySelectorAll('.hub-card');

	tabBtns.forEach((btn) => {
		btn.setAttribute('aria-pressed', btn.classList.contains('active') ? 'true' : 'false');
		btn.addEventListener('click', () => {
			const tab = btn.dataset.tab;

			tabBtns.forEach((b) => {
				b.classList.remove('active');
				b.setAttribute('aria-pressed', 'false');
			});
			btn.classList.add('active');
			btn.setAttribute('aria-pressed', 'true');

			hubCards.forEach((card) => {
				if (tab === 'all' || card.dataset.category === tab) {
					card.removeAttribute('hidden');
				} else {
					card.setAttribute('hidden', '');
				}
			});
		});
	});

	let launcherHistoryActive = false;

	const isMobileLauncherViewport = () => { var __oc4, __oc5, __oc6, __oc7;
		const coarsePointer = (((__oc5 = (__oc4 = window.matchMedia) === null || __oc4 === void 0 ? void 0 : __oc4.call(window, "(pointer: coarse)")) === null || __oc5 === void 0 ? void 0 : __oc5.matches));
		const narrowViewport = (((__oc7 = (__oc6 = window.matchMedia) === null || __oc6 === void 0 ? void 0 : __oc6.call(window, "(max-width: 820px)")) === null || __oc7 === void 0 ? void 0 : __oc7.matches));
		return Boolean(coarsePointer || narrowViewport);
	};

	const getHubTargetUrl = (el) => { var __oc8;
		if (!el) {
			return "";
		}
		if ((((__oc8 = el.dataset) === null || __oc8 === void 0 ? void 0 : __oc8.href))) {
			return el.dataset.href;
		}
		return el.href || "";
	};

	const isPlainPrimaryClick = (event) => {
		if (!event) {
			return true;
		}
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
			return false;
		}
		return event.button === undefined || event.button === 0;
	};

	const closeAppLauncher = (launcher, options = {}) => { var __oc9;
		if (!launcher) {
			return;
		}
		// Remove the frame instead of blanking it: a removed iframe also drops the
		// session-history entries it created, so history.back() below stays in this page.
		(((__oc9 = launcher.querySelector(".app-launcher__frame")) === null || __oc9 === void 0 ? void 0 : __oc9.remove()));
		launcher.setAttribute("hidden", "");
		document.body.classList.remove("app-launcher-open");
		if (!options.fromHistory && launcherHistoryActive) {
			launcherHistoryActive = false;
			history.back();
		}
	};

	const createLauncherFrame = () => {
		const frame = document.createElement("iframe");
		frame.className = "app-launcher__frame";
		frame.title = "ArcherLab app launcher";
		frame.setAttribute("allow", "accelerometer; autoplay; clipboard-read; clipboard-write; encrypted-media; gamepad; gyroscope; microphone; camera; payment; screen-wake-lock; xr-spatial-tracking");
		frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
		return frame;
	};

	const isArcherlabOrigin = (origin) => {
		try {
			const { protocol, hostname } = new URL(origin);
			return protocol === "https:" && (hostname === "archerlab.dev" || hostname.endsWith(".archerlab.dev"));
		} catch (error) {
			return false;
		}
	};

	const ensureAppLauncher = () => {
		let launcher = document.getElementById("app-launcher");
		if (launcher) {
			return launcher;
		}

		launcher = document.createElement("div");
		launcher.id = "app-launcher";
		launcher.className = "app-launcher";
		launcher.setAttribute("hidden", "");

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && !launcher.hasAttribute("hidden")) {
				closeAppLauncher(launcher);
			}
		});

		// A service inside the launcher asks to go home (its ArcherLab link) or navigate
		// top-level (for example, account.archerlab.dev which enforces frame-ancestors 'none').
		window.addEventListener("message", (event) => {
			if (!event.data) {
				return;
			}
			if (launcher.hasAttribute("hidden")) {
				return;
			}
			const frame = launcher.querySelector(".app-launcher__frame");
			if (!frame || event.source !== frame.contentWindow) {
				return;
			}
			if (!isArcherlabOrigin(event.origin)) {
				return;
			}
			if (event.data.type === "archerlab:go-home") {
				closeAppLauncher(launcher);
				return;
			}
			if (event.data.type === "archerlab:navigate-top") {
				try {
					const parsed = new URL(String(event.data.url || ""));
					if (!isArcherlabOrigin(parsed.origin)) {
						return;
					}
					window.location.assign(parsed.href);
				} catch (error) {
					return;
				}
			}
		});

		window.addEventListener("popstate", () => {
			if (!launcher.hasAttribute("hidden") && launcherHistoryActive) {
				launcherHistoryActive = false;
				closeAppLauncher(launcher, { fromHistory: true });
			}
		});

		document.body.appendChild(launcher);
		return launcher;
	};

	const launchLinkedApp = (el, event) => { var __oc10, __oc11;
		if (!isMobileLauncherViewport() || !isPlainPrimaryClick(event)) {
			return false;
		}

		const url = getHubTargetUrl(el);
		if (!url) {
			return false;
		}

		(((__oc10 = event === null || event === void 0 ? void 0 : event.preventDefault) === null || __oc10 === void 0 ? void 0 : __oc10.call(event)));
		const launcher = ensureAppLauncher();
		(((__oc11 = launcher.querySelector(".app-launcher__frame")) === null || __oc11 === void 0 ? void 0 : __oc11.remove()));
		const frame = createLauncherFrame();
		launcher.appendChild(frame);

		if (!launcherHistoryActive) {
			try {
				history.pushState({ appLauncher: true }, "", window.location.href);
				launcherHistoryActive = true;
			} catch (error) {
				launcherHistoryActive = false;
			}
		}

		launcher.removeAttribute("hidden");
		document.body.classList.add("app-launcher-open");

		if (frame) {
			frame.src = url;
		}
		return true;
	};

	document.querySelectorAll('.hub-card[href]').forEach((el) => {
		el.addEventListener('click', (event) => {
			launchLinkedApp(el, event);
		});
	});

	/* ── data-href 클릭 핸들러 ── */
	document.querySelectorAll('[data-href]').forEach((el) => {
		const openTarget = () => window.open(el.dataset.href, '_blank', 'noopener');
		el.style.cursor = 'pointer';
		el.addEventListener('click', (event) => {
			if (launchLinkedApp(el, event)) {
				return;
			}
			openTarget();
		});
		el.addEventListener('auxclick', (e) => {
			if (e.button === 1) openTarget();
		});
		el.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				if (launchLinkedApp(el, e)) {
					return;
				}
				openTarget();
			}
		});
	});

	/* ── 이미지 라이트박스 ── */
	const lightbox = document.getElementById('lightbox');
	const lightboxImg = document.getElementById('lightbox-img');
	if (lightbox && lightboxImg) {
		const closeLightbox = () => lightbox.setAttribute('hidden', '');
		const openLightbox = (el, e) => {
			e.stopPropagation();
			const target = el.tagName === 'IMG' ? el : el.querySelector('img');
			if (!target) return;
			lightboxImg.src = target.src;
			lightboxImg.alt = target.alt;
			lightbox.removeAttribute('hidden');
		};

		document.querySelectorAll('[data-lightbox]').forEach((el) => {
			el.addEventListener('click', (e) => {
				openLightbox(el, e);
			});

			el.addEventListener('keydown', (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					openLightbox(el, e);
				}
			});
		});

		lightbox.addEventListener('click', closeLightbox);
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && !lightbox.hasAttribute('hidden')) closeLightbox();
		});
	}


	const scrollTopButton = document.querySelector('[data-scroll-top]');
	if (scrollTopButton) {
		const toggleScrollTop = () => {
			const shouldShow = window.scrollY > 320;
			const isHidden = scrollTopButton.hasAttribute('hidden');
			if (shouldShow && isHidden) {
				scrollTopButton.removeAttribute('hidden');
			} else if (!shouldShow && !isHidden) {
				scrollTopButton.setAttribute('hidden', '');
			}
		};

		let ticking = false;
		const onScroll = () => {
			if (ticking) {
				return;
			}
			ticking = true;
			requestAnimationFrame(() => {
				toggleScrollTop();
				ticking = false;
			});
		};

		toggleScrollTop();
		window.addEventListener('scroll', onScroll, { passive: true });
		scrollTopButton.addEventListener('click', (event) => {
			event.preventDefault();
			window.scrollTo({ top: 0, behavior: 'smooth' });
		});
	}
});
