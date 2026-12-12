import { selectTheme } from '@mezon/store';
import { ThemeManager } from '@mezon/themes';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

type CaptchaTheme = 'dark' | 'light';
type CaptchaLocale = 'en' | 'vi';

interface MezonCaptchaExecuteOptions {
	action: string;
	container: HTMLElement;
	theme: CaptchaTheme;
	locale: CaptchaLocale;
	chatStyle: 'spoiler';
	onStepUp: () => void;
	signal: AbortSignal;
}

interface MezonCaptchaClient {
	execute(options: MezonCaptchaExecuteOptions): Promise<{ passToken?: string }>;
}

interface MezonCaptchaSdk {
	Client: new (options: { baseUrl: string; siteKey: string; theme: CaptchaTheme; locale: CaptchaLocale }) => MezonCaptchaClient;
}

declare global {
	interface Window {
		MezonCaptcha?: MezonCaptchaSdk;
	}
}

interface MezonCaptchaConfig {
	baseUrl: string;
	siteKey: string;
}

export interface MezonCaptchaHandle {
	acquireCaptchaToken: (action: string) => Promise<string | null>;
	captchaOverlay: ReactNode;
}

const PROD_HOST = 'mezon.ai';
const PROD_CAPTCHA_BASE_URL = 'https://captcha.mezon.ai';
const PROD_CAPTCHA_SITE_KEY = 'mzc_pk_prod_mezon';
const CAPTCHA_SDK_PATH = '/sdk/mezon-captcha.js';

export class CaptchaCancelledError extends Error {
	constructor() {
		super('captcha_cancelled');
		this.name = 'CaptchaCancelledError';
	}
}

export class CaptchaFailedError extends Error {
	readonly isRateLimited: boolean;

	constructor(cause: unknown) {
		super(cause instanceof Error ? cause.message : 'captcha_failed');
		this.name = 'CaptchaFailedError';
		this.isRateLimited = (cause as { status?: unknown } | null)?.status === 429;
	}
}

const isProdHost = (host: string) => host === PROD_HOST || host.endsWith(`.${PROD_HOST}`);

const resolveCaptchaConfig = (): MezonCaptchaConfig | null => {
	const baseUrl = process.env.NX_CHAT_APP_CAPTCHA_URL?.trim();
	const siteKey = process.env.NX_CHAT_APP_CAPTCHA_SITE_KEY?.trim();
	if (baseUrl && siteKey) {
		return { baseUrl: baseUrl.replace(/\/+$/, ''), siteKey };
	}
	const apiHost = (process.env.NX_CHAT_APP_API_HOST || process.env.NX_CHAT_APP_API_GW_HOST || window.location.hostname || '').trim().toLowerCase();
	return isProdHost(apiHost) ? { baseUrl: PROD_CAPTCHA_BASE_URL, siteKey: PROD_CAPTCHA_SITE_KEY } : null;
};

let captchaSdkPromise: Promise<MezonCaptchaSdk> | null = null;

const loadCaptchaSdk = (baseUrl: string): Promise<MezonCaptchaSdk> => {
	if (window.MezonCaptcha) {
		return Promise.resolve(window.MezonCaptcha);
	}
	if (captchaSdkPromise) {
		return captchaSdkPromise;
	}
	const loading = new Promise<MezonCaptchaSdk>((resolve, reject) => {
		const script = document.createElement('script');
		script.src = `${baseUrl}${CAPTCHA_SDK_PATH}`;
		script.async = true;
		script.onload = () => {
			if (window.MezonCaptcha) {
				resolve(window.MezonCaptcha);
				return;
			}
			script.remove();
			reject(new Error('captcha_sdk_unavailable'));
		};
		script.onerror = () => {
			script.remove();
			reject(new Error('captcha_sdk_load_failed'));
		};
		document.head.appendChild(script);
	});
	captchaSdkPromise = loading;
	loading.catch(() => {
		if (captchaSdkPromise === loading) {
			captchaSdkPromise = null;
		}
	});
	return loading;
};

export const useMezonCaptcha = (): MezonCaptchaHandle => {
	const { t, i18n } = useTranslation('common');
	const appTheme = useSelector(selectTheme);
	const [isChallengeVisible, setIsChallengeVisible] = useState(false);
	const abortControllerRef = useRef<AbortController | null>(null);
	const widgetRef = useRef<HTMLDivElement | null>(null);
	const widgetHostRef = useRef<HTMLDivElement | null>(null);

	const theme: CaptchaTheme = ThemeManager.getAppearanceType(appTheme);
	const locale: CaptchaLocale = i18n.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';

	useEffect(() => {
		return () => {
			abortControllerRef.current?.abort();
		};
	}, []);

	const attachWidgetHost = useCallback((node: HTMLDivElement | null) => {
		widgetHostRef.current = node;
		if (node && widgetRef.current) {
			node.replaceChildren(widgetRef.current);
		}
	}, []);

	const cancelChallenge = useCallback(() => {
		abortControllerRef.current?.abort();
	}, []);

	const acquireCaptchaToken = useCallback(
		async (action: string): Promise<string | null> => {
			const config = resolveCaptchaConfig();
			if (!config) {
				return null;
			}
			abortControllerRef.current?.abort();
			const controller = new AbortController();
			abortControllerRef.current = controller;
			const widget = document.createElement('div');
			widgetRef.current = widget;
			try {
				const sdk = await loadCaptchaSdk(config.baseUrl);
				if (controller.signal.aborted) {
					throw new CaptchaCancelledError();
				}
				const client = new sdk.Client({ baseUrl: config.baseUrl, siteKey: config.siteKey, theme, locale });
				const { passToken } = await client.execute({
					action,
					container: widget,
					theme,
					locale,
					chatStyle: 'spoiler',
					signal: controller.signal,
					onStepUp: () => {
						widgetHostRef.current?.replaceChildren(widget);
						setIsChallengeVisible(true);
					}
				});
				if (!passToken) {
					throw new Error('captcha_missing_pass_token');
				}
				return passToken;
			} catch (error) {
				if (controller.signal.aborted) {
					throw new CaptchaCancelledError();
				}
				throw new CaptchaFailedError(error);
			} finally {
				if (abortControllerRef.current === controller) {
					abortControllerRef.current = null;
					widgetRef.current = null;
					setIsChallengeVisible(false);
				}
			}
		},
		[locale, theme]
	);

	const captchaOverlay = isChallengeVisible
		? createPortal(
				<div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black bg-opacity-80" role="dialog" aria-modal="true">
					<button
						type="button"
						onClick={cancelChallenge}
						title={t('close')}
						aria-label={t('close')}
						className="absolute top-4 right-4 flex items-center justify-center w-8 h-8 text-white hover:text-red-500 focus:outline-none"
					>
						✕
					</button>
					<div ref={attachWidgetHost} className="max-w-full" />
				</div>,
				document.body
			)
		: null;

	return { acquireCaptchaToken, captchaOverlay };
};
