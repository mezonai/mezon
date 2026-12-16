import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { memo } from 'react';

type FooterModalProps = {
	createdAt?: number;
};

const FooterModal = memo(({ createdAt }: FooterModalProps) => {
	return (
		<div className="space-y-2 text-pretty text-[13px] leading-5 text-textSecondary800 dark:text-textSecondary">
			<p className="flex items-start gap-2">
				<MezonIcon icon={MzIcons16.mzLock} className="mt-0.5 shrink-0" />
				The developer&apos;s Privacy Policy and Terms of Service apply.
			</p>
			{!!createdAt && (
				<p className="flex items-center gap-2">
					<MezonIcon icon={MzIcons16.mzClock} className="shrink-0" />
					Active since {new Date(createdAt * 1000).toLocaleDateString()}
				</p>
			)}
		</div>
	);
});

export default FooterModal;
