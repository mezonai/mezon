try {
	document.documentElement.classList.add('mz-booting');
	const lightThemes = ['light', 'sunrise', 'cisher', 'calm_daylight', 'coral_studio', 'mezon_violet'];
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
	if (typeof theme === 'string' && theme.startsWith('custom:')) {
		const cachedRaw = localStorage.getItem('mezon:custom-theme-boot:v1');
		if (cachedRaw) {
			const cached = JSON.parse(cachedRaw);
			if (cached && cached.themeId === theme && cached.cssVars && typeof cached.cssVars === 'object') {
				const style = document.documentElement.style;
				for (const [k, v] of Object.entries(cached.cssVars)) {
					if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string' && !/[;{}]|url\s*\(/i.test(v)) {
						style.setProperty(k, v);
					}
				}
				const isLight = Boolean(cached.isLight);
				document.documentElement.classList.toggle('dark', !isLight);
				style.colorScheme = isLight ? 'light' : 'dark';
				if (cached.radius === 'sharp' || cached.radius === 'soft') {
					document.documentElement.setAttribute('data-mz-radius', cached.radius);
				} else {
					document.documentElement.removeAttribute('data-mz-radius');
				}
				if (cached.density === 'compact' || cached.density === 'airy') {
					document.documentElement.setAttribute('data-mz-density', cached.density);
				} else {
					document.documentElement.removeAttribute('data-mz-density');
				}
			}
		}
	} else if (typeof theme === 'string' && theme) {
		const isLight = lightThemes.includes(theme);
		document.documentElement.classList.toggle('dark', !isLight);
		document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
		document.documentElement.removeAttribute('data-mz-radius');
		document.documentElement.removeAttribute('data-mz-density');
	}
	try {
		const surfaceRaw = localStorage.getItem('mezon:surface-material:v1');
		const surface = surfaceRaw ? JSON.parse(surfaceRaw) : null;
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
		if (surface && surface.mode === 'liquid-glass') {
			const validIntensities = ['subtle', 'balanced', 'vivid'];
			const intensity = validIntensities.includes(surface.intensity) ? surface.intensity : 'balanced';
			const transparency =
				typeof surface.transparency === 'number' && isFinite(surface.transparency)
					? Math.round(Math.max(0, Math.min(100, surface.transparency)))
					: 50;
			const t = transparency / 100;
			root.setAttribute('data-mz-material', 'liquid-glass');
			root.setAttribute('data-mz-glass-intensity', intensity);
			root.setAttribute('data-mz-glass-refraction', surface.lensRefraction === false ? 'off' : 'on');
			root.setAttribute('data-mz-glass-transparency', String(transparency));
			root.style.setProperty('--mz-glass-surface-pct-light', Math.round(92 - t * 64) + '%');
			root.style.setProperty('--mz-glass-elevated-pct-light', Math.round(96 - t * 44) + '%');
			root.style.setProperty('--mz-glass-modal-pct-light', Math.round(96 - t * 38) + '%');
			root.style.setProperty('--mz-glass-island-pct-light', Math.round(96 - t * 38) + '%');
			root.style.setProperty('--mz-glass-side-pct-light', Math.round(96 - t * 36) + '%');
			root.style.setProperty('--mz-glass-settings-pct-light', Math.round(97 - t * 29) + '%');
			root.style.setProperty('--mz-glass-surface-pct-dark', Math.round(88 - t * 68) + '%');
			root.style.setProperty('--mz-glass-elevated-pct-dark', Math.round(94 - t * 50) + '%');
			root.style.setProperty('--mz-glass-modal-pct-dark', Math.round(94 - t * 44) + '%');
			root.style.setProperty('--mz-glass-island-pct-dark', Math.round(94 - t * 46) + '%');
			root.style.setProperty('--mz-glass-side-pct-dark', Math.round(94 - t * 44) + '%');
			root.style.setProperty('--mz-glass-settings-pct-dark', Math.round(96 - t * 34) + '%');
			if (theme === 'contrast') {
				root.setAttribute('data-mz-glass-suppressed', 'hc');
			} else {
				root.removeAttribute('data-mz-glass-suppressed');
			}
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
	} catch {}
} catch {
	document.documentElement.classList.remove('mz-booting');
}
