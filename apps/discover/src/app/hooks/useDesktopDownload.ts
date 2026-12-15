import { Platform, getPlatform } from '@mezon/utils';
import type { MouseEventHandler } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import type { LinuxRelease } from '../services/desktopRelease';
import { getLatestLinuxRelease, logDesktopDownload } from '../services/desktopRelease';

export const useDesktopDownload = () => {
	const { t } = useTranslation('homepage');
	const [release, setRelease] = useState<LinuxRelease>();
	const platform = getPlatform();

	useEffect(() => {
		let active = true;
		getLatestLinuxRelease().then(
			(result) => {
				if (active) setRelease(result);
			},
			() => undefined
		);
		return () => {
			active = false;
		};
	}, []);

	const downloadLinks = {
		windows: 'https://apps.microsoft.com/detail/9pf25lf1fj17',
		macos: 'https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12',
		linux: release?.downloadUrl
	};
	const downloadUrl = platform === Platform.MACOS ? downloadLinks.macos : platform === Platform.LINUX ? downloadLinks.linux : downloadLinks.windows;

	const onDownloadClick: MouseEventHandler<HTMLAnchorElement> = (event) => {
		const href = event.currentTarget.getAttribute('href');
		if (href) {
			logDesktopDownload('download clicked', {
				downloadUrl: href,
				...(href === release?.downloadUrl ? { version: release.version, manifestUrl: release.manifestUrl } : {})
			});
			return;
		}

		event.preventDefault();
		logDesktopDownload('waiting for Linux release', {});
		getLatestLinuxRelease().then(
			(result) => {
				setRelease(result);
				logDesktopDownload('download clicked', { ...result });
				window.location.assign(result.downloadUrl);
			},
			() => toast.error(t('download.error'), { toastId: 'desktop-download-error', autoClose: 5000 })
		);
	};

	return { downloadUrl, downloadLinks, version: release?.version, onDownloadClick };
};
