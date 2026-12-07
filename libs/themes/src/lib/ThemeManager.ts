export interface ThemeConfig {
	name: string;
	displayName: string;
	cssFile: string;
	color: string;
}

export const AVAILABLE_THEMES: ThemeConfig[] = [
	{
		name: 'dark',
		displayName: 'Dark Theme',
		color: '#26272B',
		cssFile: '/assets/themes/dark.css'
	},
	{
		name: 'light',
		displayName: 'Light Theme',
		color: '#FFFFFF',
		cssFile: '/assets/themes/light.css'
	},
	{
		name: 'sunrise',
		displayName: 'Sunrise Theme',
		color: 'linear-gradient(135deg, #e0c3fc, #fbc2eb, #fcd5ce, #fff1eb)',
		cssFile: '/assets/themes/sunrise.css'
	},
	{
		name: 'purple_haze',
		displayName: 'Purple Haze',
		color: 'linear-gradient(135deg, #a78bfa, #f472b6, #60a5fa)',
		cssFile: '/assets/themes/purple_haze.css'
	},
	{
		name: 'redDark',
		displayName: 'Red Dark',
		color: 'linear-gradient(135deg, #3b0a0a, #7f1d1d, #e11d48)',
		cssFile: '/assets/themes/redDark.css'
	},
	{
		name: 'abyss_dark',
		displayName: 'Abyss Dark',
		color: 'linear-gradient(135deg, #0f172a, #1e3a8a, #6d28d9)',
		cssFile: '/assets/themes/abyss_dark_.css'
	},
	{
		name: 'berrynade',
		displayName: 'Berry nade',
		color: 'linear-gradient(rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.7)), linear-gradient(161.03deg, rgb(175, 26, 108) 18.79%, rgb(194, 107, 32) 49.76%, rgb(231, 165, 37) 80.72%)',
		cssFile: '/assets/themes/berrynade.css'
	},
	{
		name: 'cisher',
		displayName: 'Cisher',
		color: 'linear-gradient(rgba(255, 255, 255, 0.65), rgba(255, 255, 255, 0.65)), linear-gradient(rgb(243, 179, 54) 31.1%, rgb(238, 133, 88) 67.09%)',
		cssFile: '/assets/themes/cisher.css'
	},
	{
		name: 'sunset',
		displayName: 'Sunset',
		color: 'linear-gradient(rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.7)), linear-gradient(141.68deg, rgb(72, 40, 140) 27.57%, rgb(219, 127, 75) 71.25%)',
		cssFile: '/assets/themes/sunset.css'
	},
	{
		name: 'contrast',
		displayName: 'High Contrast',
		color: '#000000',
		cssFile: '/assets/themes/contrast.css'
	}
];

const LIGHT_THEMES = ['light', 'sunrise', 'cisher'];

let loadingOverlay: HTMLDivElement | null = null;
let latestThemeLoadId = 0;
let loadingOverlayOwnerId: number | null = null;

const DEFAULT_THEME = 'purple_haze';
const THEME_STYLESHEET_TIMEOUT_MS = 15_000;
const CHAT_APP_BASE_PATH = '/chat/';

export class ThemeManager {
	private static getThemeStylesheetUrl(cssFile: string): string {
		const appBasePath = process.env['NODE_ENV'] === 'production' ? CHAT_APP_BASE_PATH : '/';
		return `${appBasePath}${cssFile.replace(/^\/+/, '')}`;
	}

	static isLightTheme(themeName: string): boolean {
		return LIGHT_THEMES.includes(themeName);
	}

	static getAppearanceType(themeName: string): 'light' | 'dark' {
		return this.isLightTheme(themeName) ? 'light' : 'dark';
	}

	private static showLoadingOverlay(ownerId: number): void {
		this.hideLoadingOverlay();
		loadingOverlayOwnerId = ownerId;

		loadingOverlay = document.createElement('div');
		loadingOverlay.id = 'theme-loading-overlay';
		loadingOverlay.innerHTML = `
			<div style="
				position: fixed;
				top: 0;
				left: 0;
				width: 100%;
				height: 100%;
				background: rgba(0, 0, 0, 0.8);
				display: flex;
				justify-content: center;
				align-items: center;
				z-index: 9999;
				backdrop-filter: blur(4px);
			">
				<div style="
					background: rgba(255, 255, 255, 0.1);
					padding: 20px;
					border-radius: 12px;
					display: flex;
					flex-direction: column;
					align-items: center;
					gap: 12px;
				">
					<div style="
						width: 32px;
						height: 32px;
						border: 3px solid rgba(255, 255, 255, 0.3);
						border-top: 3px solid white;
						border-radius: 50%;
						animation: spin 1s linear infinite;
					"></div>
					<div style="color: white; font-size: 14px;">Loading theme...</div>
				</div>
			</div>
			<style>
				@keyframes spin {
					0% { transform: rotate(0deg); }
					100% { transform: rotate(360deg); }
				}
			</style>
		`;

		document.body.appendChild(loadingOverlay);
	}

	private static hideLoadingOverlay(ownerId?: number): void {
		if (ownerId !== undefined && loadingOverlayOwnerId !== ownerId) return;
		if (loadingOverlay) {
			loadingOverlay.remove();
			loadingOverlay = null;
		}
		loadingOverlayOwnerId = null;
	}

	static async loadTheme(themeName: string, showLoading = true): Promise<'light' | 'dark'> {
		const theme = AVAILABLE_THEMES.find((t) => t.name === themeName);

		if (!theme) {
			console.warn(`Theme "${themeName}" not found, falling back to default theme`);
			if (themeName !== DEFAULT_THEME) {
				return this.loadTheme(DEFAULT_THEME, showLoading);
			}
			return this.getAppearanceType(DEFAULT_THEME);
		}

		const requestId = ++latestThemeLoadId;
		if (showLoading) {
			this.showLoadingOverlay(requestId);
		}

		let pendingThemeLink: HTMLLinkElement | null = null;
		try {
			const stylesheetUrl = this.getThemeStylesheetUrl(theme.cssFile);
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = stylesheetUrl;
			link.id = `theme-${themeName}`;
			pendingThemeLink = link;

			await new Promise<void>((resolve, reject) => {
				const timeoutId = setTimeout(() => {
					link.onload = null;
					link.onerror = null;
					reject(new Error(`Timed out loading theme stylesheet "${stylesheetUrl}"`));
				}, THEME_STYLESHEET_TIMEOUT_MS);

				const cleanup = () => {
					clearTimeout(timeoutId);
					link.onload = null;
					link.onerror = null;
				};

				link.onload = () => {
					cleanup();
					resolve();
				};

				link.onerror = () => {
					cleanup();
					reject(new Error(`Failed to load theme stylesheet "${stylesheetUrl}"`));
				};

				try {
					// Register handlers before appending so cached stylesheets cannot race the listeners.
					document.head.appendChild(link);
				} catch (error) {
					cleanup();
					reject(error);
				}
			});

			if (requestId !== latestThemeLoadId) {
				link.remove();
				return this.getAppearanceType(this.getCurrentTheme());
			}

			localStorage.setItem('current-theme', themeName);
			const existingThemeLinks = document.querySelectorAll('link[id^="theme-"]');
			existingThemeLinks.forEach((existingLink) => {
				if (existingLink !== link) existingLink.remove();
			});

			return this.getAppearanceType(themeName);
		} catch (error) {
			console.error(`Failed to load theme "${themeName}":`, error);

			pendingThemeLink?.remove();
			if (requestId !== latestThemeLoadId) return this.getAppearanceType(this.getCurrentTheme());

			if (themeName !== DEFAULT_THEME) {
				console.log(`Falling back to default theme: ${DEFAULT_THEME}`);
				return await this.loadTheme(DEFAULT_THEME, false);
			}

			throw error;
		} finally {
			if (showLoading) {
				setTimeout(() => {
					this.hideLoadingOverlay(requestId);
				}, 200);
			}
		}
	}

	static getCurrentTheme():
		| 'light'
		| 'dark'
		| 'sunrise'
		| 'purple_haze'
		| 'redDark'
		| 'abyss_dark'
		| 'berrynade'
		| 'cisher'
		| 'sunset'
		| 'contrast' {
		const stored = localStorage.getItem('current-theme');
		if (stored && AVAILABLE_THEMES.find((t) => t.name === stored)) {
			return stored as 'light' | 'dark' | 'sunrise' | 'purple_haze' | 'redDark' | 'abyss_dark' | 'berrynade' | 'cisher' | 'sunset' | 'contrast';
		}
		return DEFAULT_THEME;
	}

	static async initializeTheme(): Promise<
		'sunrise' | 'dark' | 'light' | 'purple_haze' | 'redDark' | 'abyss_dark' | 'berrynade' | 'cisher' | 'sunset' | 'contrast'
	> {
		const currentTheme = this.getCurrentTheme();
		try {
			return await this.loadTheme(currentTheme, false);
		} catch (error) {
			console.error('Failed to initialize theme, using default:', error);
			return await this.loadTheme(DEFAULT_THEME, false);
		}
	}

	static getAvailableThemes(): ThemeConfig[] {
		return AVAILABLE_THEMES;
	}

	static getDefaultTheme(): string {
		return DEFAULT_THEME;
	}
}
