try {
	let theme = localStorage.getItem('current-theme');
	if (!theme) {
		const appData = JSON.parse(localStorage.getItem('persist:apps') || '{}');
		const serializedTheme = appData?.themeApp ?? appData?.theme;
		if (typeof serializedTheme === 'string') {
			try {
				theme = JSON.parse(serializedTheme);
			} catch {
				theme = serializedTheme;
			}
		}
	}
	if (typeof theme === 'string') {
		document.documentElement.classList.toggle('dark', !['light', 'sunrise', 'cisher'].includes(theme));
	}
} catch {
	// Keep the default theme if the saved preference cannot be read.
}

try {
	let surfaceRaw: string | null = null;
	try {
		surfaceRaw = localStorage.getItem('mezon:surface-material:v1');
	} catch {
		surfaceRaw = null;
	}
	let surface: Record<string, unknown> | null = null;
	if (surfaceRaw) {
		try {
			surface = JSON.parse(surfaceRaw) as Record<string, unknown> | null;
		} catch {
			surface = null;
		}
	}
	const hasExplicitMode = Boolean(surface && typeof surface === 'object' && (surface.mode === 'standard' || surface.mode === 'liquid-glass'));
	let mode = hasExplicitMode ? (surface?.mode as string) : 'standard';
	if (!hasExplicitMode && typeof window !== 'undefined' && document.documentElement.dataset.mzGlassDefault === 'true') {
		let hasLargeViewport = false;
		if (typeof window.matchMedia === 'function') {
			try {
				hasLargeViewport = Boolean(window.matchMedia('(min-width: 768px)')?.matches);
			} catch {
				hasLargeViewport = typeof window.innerWidth === 'number' && isFinite(window.innerWidth) && window.innerWidth >= 768;
			}
		} else {
			hasLargeViewport = typeof window.innerWidth === 'number' && isFinite(window.innerWidth) && window.innerWidth >= 768;
		}
		if (hasLargeViewport) {
			const ua = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '';
			const platform = typeof navigator !== 'undefined' && navigator.platform ? navigator.platform : '';
			const maxTouchPoints = typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
			const isIPad = /iPad/i.test(ua) || platform === 'iPad' || (platform === 'MacIntel' && maxTouchPoints > 1);
			const isPhone = /iPhone|iPod|Windows Phone|IEMobile|Opera Mini/i.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
			mode = isIPad || !isPhone ? 'liquid-glass' : 'standard';
		}
	}
	const root = document.documentElement;
	const opacityKeys = [
		'--mz-glass-surface-pct-light',
		'--mz-glass-elevated-pct-light',
		'--mz-glass-modal-pct-light',
		'--mz-glass-island-pct-light',
		'--mz-glass-side-pct-light',
		'--mz-glass-settings-pct-light',
		'--mz-glass-surface-pct-dark',
		'--mz-glass-elevated-pct-dark',
		'--mz-glass-modal-pct-dark',
		'--mz-glass-island-pct-dark',
		'--mz-glass-side-pct-dark',
		'--mz-glass-settings-pct-dark'
	];
	if (mode === 'liquid-glass') {
		const src = surface && typeof surface === 'object' ? surface : {};
		const validIntensities = ['subtle', 'balanced', 'vivid'];
		const intensity = typeof src.intensity === 'string' && validIntensities.includes(src.intensity) ? src.intensity : 'balanced';
		const transparency =
			typeof src.transparency === 'number' && isFinite(src.transparency) ? Math.round(Math.max(0, Math.min(100, src.transparency))) : 50;
		const t = transparency / 100;
		root.setAttribute('data-mz-material', 'liquid-glass');
		root.setAttribute('data-mz-glass-intensity', intensity);
		root.setAttribute('data-mz-glass-refraction', src.lensRefraction === false ? 'off' : 'on');
		root.setAttribute('data-mz-glass-transparency', String(transparency));
		root.style.setProperty('--mz-glass-surface-pct-light', `${Math.round(92 - t * 64)}%`);
		root.style.setProperty('--mz-glass-elevated-pct-light', `${Math.round(96 - t * 44)}%`);
		root.style.setProperty('--mz-glass-modal-pct-light', `${Math.round(96 - t * 38)}%`);
		root.style.setProperty('--mz-glass-island-pct-light', `${Math.round(96 - t * 38)}%`);
		root.style.setProperty('--mz-glass-side-pct-light', `${Math.round(96 - t * 36)}%`);
		root.style.setProperty('--mz-glass-settings-pct-light', `${Math.round(97 - t * 29)}%`);
		root.style.setProperty('--mz-glass-surface-pct-dark', `${Math.round(88 - t * 68)}%`);
		root.style.setProperty('--mz-glass-elevated-pct-dark', `${Math.round(94 - t * 50)}%`);
		root.style.setProperty('--mz-glass-modal-pct-dark', `${Math.round(94 - t * 44)}%`);
		root.style.setProperty('--mz-glass-island-pct-dark', `${Math.round(94 - t * 46)}%`);
		root.style.setProperty('--mz-glass-side-pct-dark', `${Math.round(94 - t * 44)}%`);
		root.style.setProperty('--mz-glass-settings-pct-dark', `${Math.round(96 - t * 34)}%`);
	} else {
		root.removeAttribute('data-mz-material');
		root.removeAttribute('data-mz-glass-intensity');
		root.removeAttribute('data-mz-glass-refraction');
		root.removeAttribute('data-mz-glass-transparency');
		root.removeAttribute('data-mz-glass-suppressed');
		for (let i = 0; i < opacityKeys.length; i++) {
			root.style.removeProperty(opacityKeys[i]);
		}
	}
} catch {
	// Surface effects are optional and must not block startup.
}
