import { memo } from 'react';

const VERIFIED_SEAL_COLOR = '#2E99FF';
const SEAL_PATH =
	'M3.25 7.25a3.33 3.33 0 0 1 4-4a3.33 3.33 0 0 1 5.5 0a3.33 3.33 0 0 1 4 4a3.33 3.33 0 0 1 0 5.5a3.33 3.33 0 0 1-4 4a3.33 3.33 0 0 1-5.5 0a3.33 3.33 0 0 1-4-4a3.33 3.33 0 0 1 0-5.5z';
const CHECK_PATH = 'M7.25 10.25l2 1.5l3-3.5';

type VerifiedSealProps = {
	className?: string;
};

const VerifiedSeal = ({ className }: VerifiedSealProps) => (
	<svg viewBox="0 0 20 20" className={className} aria-hidden>
		<path d={SEAL_PATH} fill={VERIFIED_SEAL_COLOR} stroke={VERIFIED_SEAL_COLOR} strokeWidth={1.5} strokeLinejoin="round" />
		<path d={CHECK_PATH} fill="none" stroke="#FFFFFF" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
	</svg>
);

export default memo(VerifiedSeal);
