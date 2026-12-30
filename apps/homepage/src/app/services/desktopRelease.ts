export interface LinuxRelease {
	version: string;
	manifestUrl: string;
	downloadUrl: string;
}

export const DESKTOP_RELEASE_BASE_URL = 'https://cdn.komu.vn/release/';
const MANIFEST_NAME = 'latest-native-linux-x86_64.yml';
const REQUEST_TIMEOUT_MS = 10000;
let releasePromise: Promise<LinuxRelease> | undefined;

export const logDesktopDownload = (event: string, details: Record<string, unknown>) => {
	// eslint-disable-next-line no-console
	console.info(`[DesktopDownload] ${event}`, details);
};

export const parseLinuxRelease = (manifest: string, manifestUrl: string): LinuxRelease => {
	const readScalar = (key: string) => {
		const value = manifest.match(new RegExp(`^${key}:[ \\t]*(.*)$`, 'm'))?.[1]?.trim();
		return value?.replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
	};
	const version = readScalar('version');
	if (!version || !/^\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?(?:\+[\da-zA-Z.-]+)?$/.test(version)) {
		throw new Error('Release manifest has no valid version');
	}

	const filename = `mezon_${version}_amd64.deb`;
	const downloadUrl = new URL(readScalar('deb') || filename, manifestUrl);
	const releaseDirectory = new URL('.', manifestUrl);
	if (downloadUrl.origin !== releaseDirectory.origin || downloadUrl.pathname !== `${releaseDirectory.pathname}${filename}`) {
		throw new Error('Release manifest has an invalid Debian installer URL');
	}

	return { version, manifestUrl, downloadUrl: downloadUrl.href };
};

const fetchLinuxRelease = async (): Promise<LinuxRelease> => {
	const manifestUrl = `${DESKTOP_RELEASE_BASE_URL}${MANIFEST_NAME}`;
	const requestUrl = process.env.NODE_ENV === 'development' ? `/desktop-release/${MANIFEST_NAME}` : manifestUrl;
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
	let status: number | undefined;

	logDesktopDownload('fetching release', { platform: 'linux', manifestUrl, requestUrl });
	try {
		const response = await fetch(requestUrl, { cache: 'no-store', signal: controller.signal });
		status = response.status;
		if (!response.ok) {
			throw new Error(`Release request failed: HTTP ${status}`);
		}

		const release = parseLinuxRelease(await response.text(), manifestUrl);
		logDesktopDownload('release resolved', { platform: 'linux', status, ...release });
		return release;
	} catch (error) {
		console.error('[DesktopDownload] release fetch failed', { platform: 'linux', manifestUrl, requestUrl, status, error });
		throw error;
	} finally {
		clearTimeout(timeout);
	}
};

export const getLatestLinuxRelease = (): Promise<LinuxRelease> => {
	if (!releasePromise) {
		releasePromise = fetchLinuxRelease().catch((error) => {
			releasePromise = undefined;
			throw error;
		});
	}
	return releasePromise;
};
