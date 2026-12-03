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
	const availableThemes = ['dark', 'light', 'sunrise', 'purple_haze', 'redDark', 'abyss_dark', 'berrynade', 'cisher', 'sunset'];
	if (!availableThemes.includes(theme)) theme = 'purple_haze';
	if (localStorage.getItem('current-theme') !== theme) localStorage.setItem('current-theme', theme);
	// Keep light appearances aligned with ThemeManager.isLightTheme.
	document.documentElement.classList.toggle('dark', !['light', 'sunrise', 'cisher'].includes(theme));
} catch {
	// Ignore corrupted persist:apps — fall back to default theme so the app still boots.
}
