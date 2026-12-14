import { threadsActions, useAppDispatch } from '@mezon/store';

export type NavLinkProps = {
	readonly active?: boolean;
	readonly hasFrame?: boolean;
	readonly children?: React.ReactElement | string;
};

function NavLinkComponent({ active, hasFrame = false, children }: NavLinkProps) {
	const dispatch = useAppDispatch();
	const setTurnOffThreadMessage = () => {
		dispatch(threadsActions.setOpenThreadMessageState(false));
		dispatch(threadsActions.setValueThread(null));
	};
	const showOrbitRing = Boolean(active && !hasFrame);
	return (
		<div className="group relative flex h-[40px] w-[40px] items-center justify-center rounded-3xl">
			{(!active || hasFrame) && (
				<div className="flex absolute -left-2 items-center h-full">
					<div
						className={`${
							active
								? 'scale-y-100 h-7 bg-[var(--mz-orbit-on-rail,var(--mz-orbit,#f355ff))]'
								: 'h-5 scale-y-0 opacity-0 group-hover:scale-y-100 group-hover:opacity-100 bg-[var(--mz-rail-ink,var(--text-theme-primary))]'
						} rounded-xl w-1 transition-all duration-200 ease-out transform origin-center`}
					></div>
				</div>
			)}

			{showOrbitRing && (
				<svg
					aria-hidden="true"
					viewBox="0 0 48 48"
					className="pointer-events-none absolute left-1/2 top-1/2 h-[48px] w-[48px] -translate-x-1/2 -translate-y-1/2 overflow-visible"
				>
					<circle
						cx="24"
						cy="24"
						r="22.5"
						fill="none"
						stroke="var(--mz-orbit-on-rail, var(--mz-orbit, #f355ff))"
						strokeWidth="2.5"
						strokeLinecap="round"
						strokeDasharray="62 80"
						transform="rotate(142 24 24)"
					/>
				</svg>
			)}

			<div
				onClick={setTurnOffThreadMessage}
				className={`flex h-[40px] w-[40px] items-center justify-center overflow-hidden transition-all duration-200 ${showOrbitRing ? 'rounded-full' : ''}`}
			>
				{children}
			</div>
		</div>
	);
}

export default NavLinkComponent;
